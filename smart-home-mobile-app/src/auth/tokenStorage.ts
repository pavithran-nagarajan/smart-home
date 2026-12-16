import * as Keychain from 'react-native-keychain';

// Android Keystore-backed storage. The token never goes into AsyncStorage.
// One keychain entry per server (ADR 0012): service "smart-home.session.<server id>", username
// the same server id, password the token. The old single entry is migrated at start-up.
const LEGACY_SERVICE = 'smart-home.session';
const SERVICE_PREFIX = 'smart-home.session.';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function logDev(message: string, error: unknown): void {
  if (__DEV__) console.warn(`[tokenStorage] ${message}`, error);
}

const serviceFor = (serverId: string): string => `${SERVICE_PREFIX}${serverId.toLowerCase()}`;

async function resetService(service: string): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service });
  } catch (error) {
    logDev('clear failed', error);
  }
}

async function readLegacy(): Promise<{ username: string; password: string } | null> {
  const entry = await Keychain.getGenericPassword({ service: LEGACY_SERVICE });
  return entry ? { username: entry.username, password: entry.password } : null;
}

/**
 * The token of one server, or null. A read failure counts as signed out. An entry whose
 * username is not this server's id, or with an empty token, is cleared.
 */
export async function getToken(serverId: string): Promise<string | null> {
  const id = serverId.toLowerCase();
  try {
    const entry = await Keychain.getGenericPassword({ service: serviceFor(id) });
    if (entry) {
      if (entry.username.toLowerCase() !== id || entry.password === '') {
        await resetService(serviceFor(id));
        return null;
      }
      return entry.password;
    }
    // A failed migration leaves the old entry in place: read it, for its own server only.
    const legacy = await readLegacy();
    if (legacy && legacy.username.toLowerCase() === id && legacy.password !== '') {
      return legacy.password;
    }
    return null;
  } catch (error) {
    logDev('read failed, treating as signed out', error);
    return null;
  }
}

/** Throws if the keychain write fails. */
export async function setToken(serverId: string, token: string): Promise<void> {
  const id = serverId.toLowerCase();
  if (sweepsRunning > 0) writtenDuringSweep.add(id);
  const result = await Keychain.setGenericPassword(id, token, { service: serviceFor(id) });
  if (result === false) throw new Error('Keychain refused to store the token.');
}

/** Never throws: a failed clear must not block sign-out. Also clears a legacy entry for this server. */
export async function clearToken(serverId: string): Promise<void> {
  const id = serverId.toLowerCase();
  await resetService(serviceFor(id));
  try {
    const legacy = await readLegacy();
    if (legacy && legacy.username.toLowerCase() === id) await resetService(LEGACY_SERVICE);
  } catch (error) {
    logDev('legacy read failed', error);
  }
}

/** Moves the single-token entry of the previous build to its server's entry. Never throws. */
export async function migrateLegacySession(savedIds: string[]): Promise<void> {
  try {
    const legacy = await readLegacy();
    if (!legacy) return;
    const id = legacy.username.toLowerCase();
    const saved = savedIds.map((s) => s.toLowerCase());
    if (!UUID_RE.test(legacy.username) || legacy.password === '' || !saved.includes(id)) {
      await resetService(LEGACY_SERVICE);
      return;
    }
    const existing = await Keychain.getGenericPassword({ service: serviceFor(id) });
    if (!existing) await setToken(id, legacy.password);
    await resetService(LEGACY_SERVICE);
  } catch (error) {
    // Keep the legacy entry: getToken still reads it, and the move is retried at next start.
    logDev('migration failed', error);
  }
}

// Ids written while a sweep is running: the sweep listed the services before they existed, so
// it must not delete them.
let sweepsRunning = 0;
const writtenDuringSweep = new Set<string>();

/**
 * Deletes leftover per-server entries of servers that are no longer saved. Never throws.
 * `savedIds` may be a function, so the saved list is read again right before each delete.
 */
export async function sweepOrphanTokens(savedIds: string[] | (() => string[])): Promise<void> {
  sweepsRunning += 1;
  try {
    const currentSaved = (): Set<string> =>
      new Set((typeof savedIds === 'function' ? savedIds() : savedIds).map((s) => s.toLowerCase()));
    const services = await Keychain.getAllGenericPasswordServices();
    for (const service of services) {
      if (!service.startsWith(SERVICE_PREFIX)) continue;
      const id = service.slice(SERVICE_PREFIX.length).toLowerCase();
      if (currentSaved().has(id) || writtenDuringSweep.has(id)) continue;
      await resetService(service);
    }
  } catch (error) {
    logDev('sweep failed', error);
  } finally {
    sweepsRunning -= 1;
    if (sweepsRunning === 0) writtenDuringSweep.clear();
  }
}
