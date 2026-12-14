import { create } from 'zustand';

import { logout } from '../api/auth';
import { setClientHooks } from '../api/client';
import { ME_QUERY_KEY } from '../api/me';
import { queryClient } from '../api/queryClient';
import type { AuthOut, MeOut } from '../api/types';
import { clearSession, getSession, setSession } from '../auth/tokenStorage';
import { SIGNED_OUT_NOTICE } from '../members/messages';
import { E11, E9 } from '../server/messages';
import { ServerLimitError } from '../server/serverStorage';
import { useServerStore, type ServerTarget } from './serverStore';

export type AuthStatus = 'booting' | 'signedOut' | 'signedIn';

/** A message for the Login page. `info` is calm (signed out, account deleted); `error` is red. */
export interface AuthNotice {
  message: string;
  tone: 'error' | 'info';
}

export interface AuthState {
  status: AuthStatus;
  token: string | null;
  /** The server_id the token was issued by. */
  tokenServerId: string | null;
  /** A message for the Login page (E9 after a failed switch); cleared when the user submits. */
  notice: AuthNotice | null;
  /**
   * Read the saved session. It counts only if it was issued by the active server; a token for
   * any other server, or a failed read, means signed out.
   */
  bootstrap: (activeServerId: string | null) => Promise<void>;
  /**
   * Save the token, mark signed in and seed the ['me'] query. `serverId` is the active server id
   * captured when the request was sent; if the active server changed meanwhile, the token is
   * dropped and the user stays signed out.
   */
  signIn: (auth: AuthOut, serverId: string | null) => Promise<void>;
  /**
   * Clear the keychain and the query cache, then mark signed out. `notice` is shown on the Login
   * page (for example after a 401 or after the account was deleted). A plain Logout passes none.
   */
  signOut: (notice?: AuthNotice) => Promise<void>;
  /**
   * Make `target` the active server (design 8.3). The order matters: the old session is revoked
   * (best effort, 5 s) with the old token on the old server, then forgotten locally, and only
   * then does the new server become active, so the old token can never reach the new server.
   * Returns 'same' when `target` is the server already active (the session stays valid).
   * Throws E11 (cap) before anything changes. If the keychain refuses the new server (E9), the
   * user is signed out on the old server and `notice` carries the message for its Login page.
   */
  switchToServer: (target: ServerTarget) => Promise<'same' | 'switched'>;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'booting',
  token: null,
  tokenServerId: null,
  notice: null,

  bootstrap: async (activeServerId) => {
    const session = await getSession();
    if (session && activeServerId !== null && session.serverId === activeServerId.toLowerCase()) {
      set({ status: 'signedIn', token: session.token, tokenServerId: session.serverId });
      return;
    }
    if (session) await clearSession();
    set({ status: 'signedOut', token: null, tokenServerId: null });
  },

  signIn: async (auth, serverId) => {
    if (serverId === null || useServerStore.getState().activeServerId !== serverId) {
      return; // The user changed server while the request was running: drop the token.
    }
    try {
      await setSession(serverId, auth.access_token);
    } catch (error) {
      // Keep the session in memory; the user will have to sign in again after a restart.
      if (__DEV__) console.warn('[authStore] could not persist token', error);
    }
    if (useServerStore.getState().activeServerId !== serverId) {
      // The server changed while the token was being written: do not keep a token for it.
      await clearSession();
      return;
    }
    const me: MeOut = { user: auth.user, home: auth.home };
    queryClient.setQueryData(ME_QUERY_KEY, me);
    set({ status: 'signedIn', token: auth.access_token, tokenServerId: serverId });
  },

  signOut: async (notice) => {
    // Update state first so the UI switches stacks immediately and the old token is not reused.
    set({ status: 'signedOut', token: null, tokenServerId: null, notice: notice ?? null });
    queryClient.clear();
    await clearSession();
  },

  switchToServer: async (target) => {
    if (target.serverId === useServerStore.getState().activeServerId) {
      await useServerStore.getState().saveAndActivate(target);
      return 'same';
    }
    // Fail early, while the user is still signed in, for what can be checked up front (E11).
    useServerStore.getState().assertCanActivate(target);
    if (get().status === 'signedIn') {
      try {
        await logout();
      } catch {
        // Ignored on purpose: the token is deleted locally either way.
      }
    }
    await get().signOut();
    try {
      await useServerStore.getState().saveAndActivate(target);
    } catch (error) {
      // Signed out on the old server: its Login page shows the error (design 8.3).
      set({ notice: { message: error instanceof ServerLimitError ? E11 : E9, tone: 'error' } });
      throw error;
    }
    return 'switched';
  },
}));

// Let the API client read the active server and the session, and sign out on 401, without
// importing the stores.
setClientHooks({
  getActiveServer: () => {
    const server = useServerStore.getState().activeServer();
    return server ? { id: server.id, baseUrl: server.baseUrl } : null;
  },
  getSession: () => {
    const { token, tokenServerId } = useAuthStore.getState();
    return token && tokenServerId ? { serverId: tokenServerId, token } : null;
  },
  onUnauthorized: (session) => {
    // A late 401 for an old token must not sign out a newer session or another server.
    const { token, tokenServerId } = useAuthStore.getState();
    const active = useServerStore.getState().activeServerId;
    if (
      token === session.token &&
      tokenServerId === session.serverId &&
      active === session.serverId
    ) {
      void useAuthStore.getState().signOut({ message: SIGNED_OUT_NOTICE, tone: 'info' });
    }
  },
});
