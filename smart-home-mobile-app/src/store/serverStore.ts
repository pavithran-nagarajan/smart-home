import { create } from 'zustand';

import {
  MAX_SERVERS,
  ServerLimitError,
  readServers,
  writeServers,
  type SavedServer,
} from '../server/serverStorage';

export type ServerStatus = 'booting' | 'ready';

export interface ServerTarget {
  serverId: string;
  baseUrl: string;
}

export interface ServerState {
  status: ServerStatus;
  servers: SavedServer[];
  activeServerId: string | null;
  /** The active saved server, or null. */
  activeServer: () => SavedServer | null;
  /** Read the saved list from the keychain. Never fails: a bad record is a first run. */
  bootstrap: () => Promise<void>;
  /**
   * Upsert by server id (a known server gets its new address), drop any other entry that used
   * the same address, make it active, write, and only then update the state.
   * Throws ServerLimitError (E11) or ServerStorageError (E9); the state stays unchanged.
   */
  saveAndActivate: (target: ServerTarget) => Promise<void>;
  /** Throws ServerLimitError (E11) if activating `target` would exceed the cap. No side effects. */
  assertCanActivate: (target: ServerTarget) => void;
  /** Cache the home name for the server list. The write is best effort. */
  setHomeName: (serverId: string, name: string | null) => Promise<void>;
}

/** The server list after activating `serverId`; throws ServerLimitError over the cap. */
function planActivation(
  current: SavedServer[],
  serverId: string,
  baseUrl: string,
  now: string,
): SavedServer[] {
  const existing = current.find((s) => s.id === serverId);
  const entry: SavedServer = existing
    ? { ...existing, baseUrl, lastUsedAt: now }
    : { id: serverId, baseUrl, homeName: null, addedAt: now, lastUsedAt: now };
  // Any other entry with this address is stale: the address now belongs to this server.
  const others = current.filter((s) => s.id !== serverId && s.baseUrl !== baseUrl);
  const servers = [...others, entry];
  if (servers.length > MAX_SERVERS) throw new ServerLimitError();
  return servers;
}

// Writes to the keychain record run one after another, each reading the latest state when it
// starts, so a slow write can never overwrite a newer one with a stale snapshot.
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => undefined);
  return run;
}

export const useServerStore = create<ServerState>()((set, get) => ({
  status: 'booting',
  servers: [],
  activeServerId: null,

  activeServer: () => {
    const { servers, activeServerId } = get();
    return servers.find((s) => s.id === activeServerId) ?? null;
  },

  bootstrap: async () => {
    const record = await readServers();
    set({ status: 'ready', servers: record.servers, activeServerId: record.activeServerId });
  },

  assertCanActivate: ({ serverId, baseUrl }) => {
    planActivation(get().servers, serverId, baseUrl, new Date().toISOString());
  },

  saveAndActivate: ({ serverId, baseUrl }) =>
    enqueue(async () => {
      const now = new Date().toISOString();
      const servers = planActivation(get().servers, serverId, baseUrl, now);
      await writeServers({ v: 1, activeServerId: serverId, servers });
      set({ servers, activeServerId: serverId });
    }),

  setHomeName: (serverId, name) =>
    enqueue(async () => {
      const { servers, activeServerId } = get();
      const target = servers.find((s) => s.id === serverId);
      if (!target || target.homeName === name) return;
      const next = servers.map((s) => (s.id === serverId ? { ...s, homeName: name } : s));
      set({ servers: next });
      try {
        await writeServers({ v: 1, activeServerId, servers: next });
      } catch {
        // Best effort: the name is only a cache for the server list.
      }
    }),
}));
