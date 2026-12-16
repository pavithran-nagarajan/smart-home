import * as Keychain from 'react-native-keychain';

import {
  clearToken,
  getToken,
  migrateLegacySession,
  setToken,
  sweepOrphanTokens,
} from '../../src/auth/tokenStorage';

const mocked = jest.mocked(Keychain);
const ID_A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ID_B = '7d1f2a3b-1111-4222-8333-444455556666';
const LEGACY = { service: 'smart-home.session' };
const svc = (id: string) => ({ service: `smart-home.session.${id}` });

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
});

describe('tokenStorage per server', () => {
  it('returns null when nothing is stored', async () => {
    await expect(getToken(ID_A)).resolves.toBeNull();
  });

  it('stores the token under the server id, in that server service', async () => {
    await setToken(ID_A, 'abc');
    expect(mocked.setGenericPassword).toHaveBeenCalledWith(ID_A, 'abc', svc(ID_A));
    await expect(getToken(ID_A)).resolves.toBe('abc');
  });

  it('keeps one token per server', async () => {
    await setToken(ID_A, 'tok-A');
    await setToken(ID_B, 'tok-B');
    await expect(getToken(ID_A)).resolves.toBe('tok-A');
    await expect(getToken(ID_B)).resolves.toBe('tok-B');
    await clearToken(ID_A);
    await expect(getToken(ID_A)).resolves.toBeNull();
    await expect(getToken(ID_B)).resolves.toBe('tok-B');
  });

  it('clears a token whose username is another server id', async () => {
    await Keychain.setGenericPassword(ID_B, 'x', svc(ID_A));
    await expect(getToken(ID_A)).resolves.toBeNull();
    await expect(Keychain.getGenericPassword(svc(ID_A))).resolves.toBe(false);
  });

  it('clears an entry with an empty token', async () => {
    await Keychain.setGenericPassword(ID_A, '', svc(ID_A));
    await expect(getToken(ID_A)).resolves.toBeNull();
    await expect(Keychain.getGenericPassword(svc(ID_A))).resolves.toBe(false);
  });

  it('treats a failed read as no token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('keystore broken'));
    await expect(getToken(ID_A)).resolves.toBeNull();
    warn.mockRestore();
  });

  it('throws when the keychain refuses a write', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(setToken(ID_A, 'abc')).rejects.toThrow();
  });

  it('does not throw when clearing fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.resetGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(clearToken(ID_A)).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('legacy single-token migration', () => {
  it('moves the legacy token to its saved server, deleting the legacy entry only afterwards', async () => {
    await Keychain.setGenericPassword(ID_A, 'old', LEGACY);
    const order: string[] = [];
    mocked.setGenericPassword.mockImplementationOnce(async (u, p, o) => {
      order.push('set');
      return { service: (o as { service: string }).service, storage: 'mock' } as never;
    });
    mocked.resetGenericPassword.mockImplementationOnce(async () => {
      order.push('reset');
      return true;
    });
    await migrateLegacySession([ID_A, ID_B]);
    expect(order).toEqual(['set', 'reset']);
  });

  it('end to end: the token is readable per server and the legacy entry is gone', async () => {
    await Keychain.setGenericPassword(ID_A, 'old', LEGACY);
    await migrateLegacySession([ID_A]);
    await expect(getToken(ID_A)).resolves.toBe('old');
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
    await expect(Keychain.getGenericPassword(svc(ID_A))).resolves.toMatchObject({
      password: 'old',
    });
  });

  it('does not overwrite an existing per-server token', async () => {
    await Keychain.setGenericPassword(ID_A, 'old', LEGACY);
    await setToken(ID_A, 'newer');
    await migrateLegacySession([ID_A]);
    await expect(getToken(ID_A)).resolves.toBe('newer');
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
  });

  it('keeps the legacy entry when the copy fails, and reads it as a fallback for that server only', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await Keychain.setGenericPassword(ID_A, 'old', LEGACY);
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await migrateLegacySession([ID_A]);
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toMatchObject({ password: 'old' });
    await expect(getToken(ID_A)).resolves.toBe('old');
    await expect(getToken(ID_B)).resolves.toBeNull();
    await migrateLegacySession([ID_A]); // retried at the next start
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
    warn.mockRestore();
  });

  it('deletes a legacy entry for a server that is not saved', async () => {
    await Keychain.setGenericPassword(ID_B, 'old', LEGACY);
    await migrateLegacySession([ID_A]);
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
    await expect(getToken(ID_B)).resolves.toBeNull();
  });

  it.each([
    ['session', 'old'],
    ['not-a-uuid', 'old'],
    [ID_A, ''],
  ])('deletes a legacy entry with username %j and token %j', async (username, token) => {
    await Keychain.setGenericPassword(username, token, LEGACY);
    await migrateLegacySession([ID_A]);
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
    await expect(getToken(ID_A)).resolves.toBeNull();
  });

  it('does nothing when there is no legacy entry, and never throws', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await migrateLegacySession([ID_A]);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(migrateLegacySession([ID_A])).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it('clearToken also clears the legacy entry of that server', async () => {
    await Keychain.setGenericPassword(ID_A, 'old', LEGACY);
    await clearToken(ID_A);
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toBe(false);
  });

  it('clearToken leaves the legacy entry of another server', async () => {
    await Keychain.setGenericPassword(ID_B, 'old', LEGACY);
    await clearToken(ID_A);
    await expect(Keychain.getGenericPassword(LEGACY)).resolves.toMatchObject({ password: 'old' });
  });
});

describe('sweepOrphanTokens', () => {
  it('deletes only session entries of servers that are not saved', async () => {
    await setToken(ID_A, 'a');
    await setToken(ID_B, 'b');
    await Keychain.setGenericPassword('servers', '{}', { service: 'smart-home.servers' });
    await sweepOrphanTokens([ID_A]);
    await expect(getToken(ID_A)).resolves.toBe('a');
    await expect(getToken(ID_B)).resolves.toBeNull();
    await expect(
      Keychain.getGenericPassword({ service: 'smart-home.servers' }),
    ).resolves.toMatchObject({ password: '{}' });
  });

  it('swallows errors', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getAllGenericPasswordServices.mockRejectedValueOnce(new Error('boom'));
    await expect(sweepOrphanTokens([ID_A])).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
