import * as Keychain from 'react-native-keychain';

// Android Keystore-backed storage. The token never goes into AsyncStorage.
// The keychain username is the server_id the token was issued by (design 8.2).
const SERVICE = 'smart-home.session';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StoredSession {
  serverId: string;
  token: string;
}

function logDev(message: string, error: unknown): void {
  if (__DEV__) console.warn(`[tokenStorage] ${message}`, error);
}

/**
 * Returns the stored session, or null if none exists or the keychain read fails.
 * An entry from an older build (username "session", not a server id) counts as no token and is
 * cleared.
 */
export async function getSession(): Promise<StoredSession | null> {
  try {
    const credentials = await Keychain.getGenericPassword({ service: SERVICE });
    if (!credentials) return null;
    if (!UUID_RE.test(credentials.username)) {
      await clearSession();
      return null;
    }
    if (credentials.password === '') {
      await clearSession();
      return null;
    }
    return { serverId: credentials.username.toLowerCase(), token: credentials.password };
  } catch (error) {
    logDev('read failed, treating as signed out', error);
    return null;
  }
}

/** Throws if the keychain write fails. */
export async function setSession(serverId: string, token: string): Promise<void> {
  const result = await Keychain.setGenericPassword(serverId.toLowerCase(), token, {
    service: SERVICE,
  });
  if (result === false) throw new Error('Keychain refused to store the token.');
}

/** Never throws: a failed clear must not block sign-out. */
export async function clearSession(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE });
  } catch (error) {
    logDev('clear failed', error);
  }
}
