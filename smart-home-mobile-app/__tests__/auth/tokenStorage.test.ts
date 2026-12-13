import * as Keychain from 'react-native-keychain';

import { clearSession, getSession, setSession } from '../../src/auth/tokenStorage';

const mocked = jest.mocked(Keychain);
const SERVER_ID = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
});

describe('tokenStorage', () => {
  it('returns null when nothing is stored', async () => {
    await expect(getSession()).resolves.toBeNull();
  });

  it('stores the token under the server id, in the session service', async () => {
    await setSession(SERVER_ID, 'abc');
    expect(mocked.setGenericPassword).toHaveBeenCalledWith(SERVER_ID, 'abc', {
      service: 'smart-home.session',
    });
    await expect(getSession()).resolves.toEqual({ serverId: SERVER_ID, token: 'abc' });
  });

  it('clears the session', async () => {
    await setSession(SERVER_ID, 'abc');
    await clearSession();
    await expect(getSession()).resolves.toBeNull();
  });

  it('treats an entry from an older build (username "session") as no token and clears it', async () => {
    await Keychain.setGenericPassword('session', 'old-token', { service: 'smart-home.session' });
    await expect(getSession()).resolves.toBeNull();
    expect(mocked.resetGenericPassword).toHaveBeenCalledWith({ service: 'smart-home.session' });
    await expect(Keychain.getGenericPassword({ service: 'smart-home.session' })).resolves.toBe(
      false,
    );
  });

  it('treats a failed read as no token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('keystore broken'));
    await expect(getSession()).resolves.toBeNull();
    warn.mockRestore();
  });

  it('throws when the keychain refuses a write', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(setSession(SERVER_ID, 'abc')).rejects.toThrow();
  });

  it('does not throw when clearing fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.resetGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(clearSession()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
