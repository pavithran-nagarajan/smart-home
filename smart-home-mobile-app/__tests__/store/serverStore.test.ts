import * as Keychain from 'react-native-keychain';

import { readServers, ServerLimitError, ServerStorageError } from '../../src/server/serverStorage';
import { useServerStore } from '../../src/store/serverStore';

const mocked = jest.mocked(Keychain);
const ID_A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ID_B = '7d1f2a3b-1111-4222-8333-444455556666';

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
});

const store = () => useServerStore.getState();

describe('serverStore', () => {
  it('starts booting; bootstrap on first run is ready and empty', async () => {
    expect(store().status).toBe('booting');
    await store().bootstrap();
    expect(store()).toMatchObject({ status: 'ready', servers: [], activeServerId: null });
    expect(store().activeServer()).toBeNull();
  });

  it('bootstrap loads the saved list and the active server', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
    await store().bootstrap();
    expect(store().status).toBe('ready');
    expect(store().activeServerId).toBe(ID_A);
    expect(store().activeServer()?.baseUrl).toBe('http://192.168.1.20:8000');
  });

  it('saveAndActivate adds, activates and persists', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    expect(store().activeServerId).toBe(ID_A);
    expect(store().servers).toHaveLength(1);
    expect(store().servers[0]).toMatchObject({ id: ID_A, homeName: null });
    await expect(readServers()).resolves.toMatchObject({ activeServerId: ID_A });
  });

  it('upserts by server id: a known server gets its new address', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    const addedAt = store().servers[0]?.addedAt;
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://homeserver.ts.net' });
    expect(store().servers).toHaveLength(1);
    expect(store().servers[0]).toMatchObject({ baseUrl: 'http://homeserver.ts.net', addedAt });
  });

  it('an address taken over by another server id replaces the old entry', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.20:8000' });
    expect(store().servers.map((s) => s.id)).toEqual([ID_B]);
    expect(store().activeServerId).toBe(ID_B);
  });

  it('keeps other servers when switching the active one', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.30:8000' });
    expect(store().servers).toHaveLength(2);
    expect(store().activeServerId).toBe(ID_B);
  });

  it('a write failure leaves the state unchanged and throws', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    const before = store().servers;
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(
      store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.30:8000' }),
    ).rejects.toBeInstanceOf(ServerStorageError);
    expect(store().servers).toBe(before);
    expect(store().activeServerId).toBe(ID_A);
  });

  it('caps the list at 20 servers', async () => {
    for (let i = 0; i < 20; i += 1) {
      await store().saveAndActivate({ serverId: `id-${i}`, baseUrl: `http://10.0.0.${i + 1}` });
    }
    expect(store().servers).toHaveLength(20);
    await expect(
      store().saveAndActivate({ serverId: 'id-new', baseUrl: 'http://10.0.1.1' }),
    ).rejects.toBeInstanceOf(ServerLimitError);
    expect(store().servers).toHaveLength(20);
    // An existing server can still be re-saved at the cap.
    await store().saveAndActivate({ serverId: 'id-3', baseUrl: 'http://10.0.9.9' });
    expect(store().servers).toHaveLength(20);
  });

  it('setHomeName caches the name and persists it', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await store().setHomeName(ID_A, "Priya's Home");
    expect(store().servers[0]?.homeName).toBe("Priya's Home");
    await expect(readServers()).resolves.toMatchObject({
      servers: [{ homeName: "Priya's Home" }],
    });
  });

  it('setHomeName ignores unknown servers and survives a failed write', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await store().setHomeName('unknown', 'x');
    expect(store().servers[0]?.homeName).toBeNull();
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(store().setHomeName(ID_A, 'Name')).resolves.toBeUndefined();
    expect(store().servers[0]?.homeName).toBe('Name');
  });

  it('saveAndActivate returns the ids of entries dropped for using the same address', async () => {
    await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await expect(
      store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.30:8000' }),
    ).resolves.toEqual({ droppedIds: [] });
    await expect(
      store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.20:8000' }),
    ).resolves.toEqual({ droppedIds: [ID_A] });
    expect(store().servers.map((s) => s.id)).toEqual([ID_B]);
  });

  describe('removeServer', () => {
    beforeEach(async () => {
      await store().saveAndActivate({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
      await store().saveAndActivate({ serverId: ID_B, baseUrl: 'http://192.168.1.30:8000' });
    });

    it('removes a non-active server and keeps the active one', async () => {
      await store().removeServer(ID_A);
      expect(store().servers.map((s) => s.id)).toEqual([ID_B]);
      expect(store().activeServerId).toBe(ID_B);
      expect((await readServers()).servers.map((s) => s.id)).toEqual([ID_B]);
    });

    it('removing the active server leaves no active server', async () => {
      await store().removeServer(ID_B);
      expect(store().servers.map((s) => s.id)).toEqual([ID_A]);
      expect(store().activeServerId).toBeNull();
      expect((await readServers()).activeServerId).toBeNull();
    });

    it('an unknown id is a no-op that writes nothing', async () => {
      mocked.setGenericPassword.mockClear();
      await store().removeServer('00000000-0000-4000-8000-000000000000');
      expect(mocked.setGenericPassword).not.toHaveBeenCalled();
      expect(store().servers).toHaveLength(2);
    });

    it('a write failure throws ServerStorageError and leaves the state unchanged', async () => {
      mocked.setGenericPassword.mockResolvedValueOnce(false);
      await expect(store().removeServer(ID_A)).rejects.toBeInstanceOf(ServerStorageError);
      expect(store().servers).toHaveLength(2);
      expect(store().activeServerId).toBe(ID_B);
    });
  });
});
