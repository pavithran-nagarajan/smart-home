import * as Keychain from 'react-native-keychain';

import { clearToken, getToken, setToken } from '../../src/auth/tokenStorage';

const mocked = jest.mocked(Keychain);

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
});

describe('tokenStorage', () => {
  it('returns null when nothing is stored', async () => {
    await expect(getToken()).resolves.toBeNull();
  });

  it('stores and reads a token under the app service', async () => {
    await setToken('abc');
    expect(mocked.setGenericPassword).toHaveBeenCalledWith('session', 'abc', {
      service: 'smart-home.session',
    });
    await expect(getToken()).resolves.toBe('abc');
  });

  it('clears the token', async () => {
    await setToken('abc');
    await clearToken();
    await expect(getToken()).resolves.toBeNull();
  });

  it('treats a failed read as no token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('keystore broken'));
    await expect(getToken()).resolves.toBeNull();
    warn.mockRestore();
  });

  it('throws when the keychain refuses a write', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(setToken('abc')).rejects.toThrow();
  });

  it('does not throw when clearing fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.resetGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await expect(clearToken()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
