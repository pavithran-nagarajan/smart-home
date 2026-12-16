import { useAuthStore } from './authStore';
import { useServerStore } from './serverStore';

export interface SessionStamp {
  serverId: string | null;
  token: string | null;
}

/** The server and token in use right now; take it before sending a request. */
export function currentSession(): SessionStamp {
  const { token, tokenServerId } = useAuthStore.getState();
  return { serverId: tokenServerId, token };
}

/**
 * True while `stamp` is still the active server's session. An answer to a request sent under an
 * older session (another server, or after sign-out and sign-in) must not be written into caches.
 */
export function isCurrentSession(stamp: SessionStamp): boolean {
  const { token, tokenServerId } = useAuthStore.getState();
  return (
    stamp.serverId !== null &&
    stamp.token === token &&
    stamp.serverId === tokenServerId &&
    stamp.serverId === useServerStore.getState().activeServerId
  );
}
