import * as Keychain from 'react-native-keychain';

import { readServers, ServerStorageError, writeServers } from '../../src/server/serverStorage';

const mocked = jest.mocked(Keychain);

const SERVER = {
  id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10',
  baseUrl: 'http://192.168.1.20:8000',
  homeName: "Priya's Home",
  addedAt: '2026-12-13T10:00:00Z',
  lastUsedAt: '2026-12-13T10:00:00Z',
};

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('serverStorage', () => {
  it('first run is empty', async () => {
    await expect(readServers()).resolves.toEqual({ v: 1, activeServerId: null, servers: [] });
  });

  it('round-trips a record under its own keychain service', async () => {
    const record = { v: 1 as const, activeServerId: SERVER.id, servers: [SERVER] };
    await writeServers(record);
    expect(mocked.setGenericPassword).toHaveBeenCalledWith('servers', JSON.stringify(record), {
      service: 'smart-home.servers',
    });
    await expect(readServers()).resolves.toEqual(record);
  });

  it('does not share an entry with the session token service', async () => {
    await Keychain.setGenericPassword('x', 'token', { service: 'smart-home.session' });
    await expect(readServers()).resolves.toEqual({ v: 1, activeServerId: null, servers: [] });
  });

  it('treats corrupt JSON as empty', async () => {
    await Keychain.setGenericPassword('servers', '{not json', { service: 'smart-home.servers' });
    await expect(readServers()).resolves.toEqual({ v: 1, activeServerId: null, servers: [] });
  });

  it('treats a record that fails validation as empty', async () => {
    await Keychain.setGenericPassword('servers', JSON.stringify({ v: 2, servers: [] }), {
      service: 'smart-home.servers',
    });
    await expect(readServers()).resolves.toEqual({ v: 1, activeServerId: null, servers: [] });
  });

  it('treats a failed keychain read as empty', async () => {
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('keystore'));
    await expect(readServers()).resolves.toEqual({ v: 1, activeServerId: null, servers: [] });
  });

  it('an active id that is not in the list becomes null', async () => {
    await writeServers({ v: 1, activeServerId: 'other', servers: [SERVER] });
    await expect(readServers()).resolves.toEqual({
      v: 1,
      activeServerId: null,
      servers: [SERVER],
    });
  });

  it('write throws ServerStorageError when the keychain refuses or fails', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(writeServers({ v: 1, activeServerId: null, servers: [] })).rejects.toBeInstanceOf(
      ServerStorageError,
    );
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(writeServers({ v: 1, activeServerId: null, servers: [] })).rejects.toBeInstanceOf(
      ServerStorageError,
    );
  });
});
