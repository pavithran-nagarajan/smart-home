import * as Keychain from 'react-native-keychain';

// Android Keystore-backed storage. The token never goes into AsyncStorage.
const SERVICE = 'smart-home.session';
const USERNAME = 'session';

function logDev(message: string, error: unknown): void {
  if (__DEV__) console.warn(`[tokenStorage] ${message}`, error);
}

/** Returns the stored token, or null if none exists or the keychain read fails. */
export async function getToken(): Promise<string | null> {
  try {
    const credentials = await Keychain.getGenericPassword({ service: SERVICE });
    return credentials ? credentials.password : null;
  } catch (error) {
    logDev('read failed, treating as signed out', error);
    return null;
  }
}

/** Throws if the keychain write fails. */
export async function setToken(token: string): Promise<void> {
  const result = await Keychain.setGenericPassword(USERNAME, token, { service: SERVICE });
  if (result === false) throw new Error('Keychain refused to store the token.');
}

/** Never throws: a failed clear must not block sign-out. */
export async function clearToken(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE });
  } catch (error) {
    logDev('clear failed', error);
  }
}
