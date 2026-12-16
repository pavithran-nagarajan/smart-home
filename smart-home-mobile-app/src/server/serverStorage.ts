import * as Keychain from 'react-native-keychain';
import { z } from 'zod';

import { parseServerAddress } from './address';

// Saved servers and the active one, as one small JSON record in the keychain (design 8.2).
// The list is not secret, but this avoids a new native module (ADR 0006).
const SERVICE = 'smart-home.servers';
const USERNAME = 'servers';

export const MAX_SERVERS = 20;

const savedServerSchema = z.object({
  id: z.string().min(1),
  baseUrl: z.string().min(1),
  homeName: z.string().nullable(),
  addedAt: z.string(),
  lastUsedAt: z.string(),
});

const recordSchema = z.object({
  v: z.literal(1),
  activeServerId: z.string().nullable(),
  servers: z.array(savedServerSchema).max(MAX_SERVERS),
});

export type SavedServer = z.infer<typeof savedServerSchema>;
export type ServersRecord = z.infer<typeof recordSchema>;

/** The record could not be written to the keychain (message E9). */
export class ServerStorageError extends Error {
  constructor(message = 'Could not save the server list.') {
    super(message);
    this.name = 'ServerStorageError';
  }
}

/** Saving one more server would exceed MAX_SERVERS (message E11). */
export class ServerLimitError extends Error {
  constructor() {
    super(`At most ${MAX_SERVERS} servers can be saved.`);
    this.name = 'ServerLimitError';
  }
}

export function emptyRecord(): ServersRecord {
  return { v: 1, activeServerId: null, servers: [] };
}

function warnDev(message: string, error?: unknown): void {
  if (__DEV__) console.warn(`[serverStorage] ${message}`, error ?? '');
}

/** Never throws. Missing, unreadable or invalid data is treated as a first run. */
export async function readServers(): Promise<ServersRecord> {
  let raw: string;
  try {
    const credentials = await Keychain.getGenericPassword({ service: SERVICE });
    if (!credentials) return emptyRecord();
    raw = credentials.password;
  } catch (error) {
    warnDev('read failed, treating as first run', error);
    return emptyRecord();
  }
  try {
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      warnDev('saved servers are invalid, treating as first run', parsed.error);
      return emptyRecord();
    }
    // Re-validate every saved address: the single client rule "http only to home-network hosts"
    // must hold even for data read back from storage. Invalid entries are dropped.
    const servers: SavedServer[] = [];
    for (const s of parsed.data.servers) {
      const address = parseServerAddress(s.baseUrl);
      if (address.ok) servers.push({ ...s, id: s.id.toLowerCase(), baseUrl: address.baseUrl });
      else warnDev('dropped a saved server with an invalid address');
    }
    // Server ids are kept lower-case everywhere (as checkServer and the token storage do), so
    // the comparison "token's server is the active server" cannot fail on letter case.
    const record = {
      ...parsed.data,
      activeServerId: parsed.data.activeServerId?.toLowerCase() ?? null,
      servers,
    };
    const known = record.servers.some((s) => s.id === record.activeServerId);
    return known ? record : { ...record, activeServerId: null };
  } catch (error) {
    warnDev('saved servers are not valid JSON, treating as first run', error);
    return emptyRecord();
  }
}

/** Throws ServerStorageError if the keychain refuses, so callers can keep the old state. */
export async function writeServers(record: ServersRecord): Promise<void> {
  try {
    const result = await Keychain.setGenericPassword(USERNAME, JSON.stringify(record), {
      service: SERVICE,
    });
    if (result === false) throw new ServerStorageError();
  } catch (error) {
    if (error instanceof ServerStorageError) throw error;
    throw new ServerStorageError();
  }
}
