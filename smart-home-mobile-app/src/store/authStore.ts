import { create } from 'zustand';

import { setClientHooks } from '../api/client';
import { ME_QUERY_KEY } from '../api/me';
import { queryClient } from '../api/queryClient';
import { probeSession, revokeSession } from '../api/session';
import type { AuthOut, MeOut } from '../api/types';
import { clearToken, getToken, setToken } from '../auth/tokenStorage';
import { SIGNED_OUT_NOTICE } from '../members/messages';
import { displayAddress } from '../server/address';
import { checkServer } from '../server/checkServer';
import { E9, sessionEndedNotice } from '../server/messages';
import { useServerStore, type ServerTarget } from './serverStore';

export type AuthStatus = 'booting' | 'signedOut' | 'signedIn';

/** A message for the Login page. `info` is calm (signed out, account deleted); `error` is red. */
export interface AuthNotice {
  message: string;
  tone: 'error' | 'info';
}

export interface AuthState {
  status: AuthStatus;
  /** The active server's token, or null. */
  token: string | null;
  /** The server_id the token was issued by (always the active server while signed in). */
  tokenServerId: string | null;
  /** A message for the Login page; cleared when the user submits. */
  notice: AuthNotice | null;
  /**
   * Read the active server's saved sign-in. Other servers' sign-ins are left alone. No token,
   * no active server, or a failed read means signed out.
   */
  bootstrap: (activeServerId: string | null) => Promise<void>;
  /**
   * Save the token for `serverId`, mark signed in and seed the ['me'] query. `serverId` is the
   * active server id captured when the request was sent; if the active server changed meanwhile,
   * the token is dropped and the user stays signed out.
   */
  signIn: (auth: AuthOut, serverId: string | null) => Promise<void>;
  /**
   * Mark signed out, clear the query cache and delete the CURRENT server's token only. `notice`
   * is shown on the Login page. Other servers stay signed in (ADR 0012).
   */
  signOut: (notice?: AuthNotice) => Promise<void>;
  /**
   * Make `target` the active server and show its Home (stored sign-in still works) or its Login
   * (none, or it has ended). The old server's session is kept, not revoked. Returns 'same' when
   * `target` is already active. Throws E11 (cap) before anything changes, or E9 (keychain
   * refused); then the user stays on the old server, still signed in.
   */
  openServer: (target: ServerTarget) => Promise<'same' | 'signedIn' | 'signedOut'>;
  /**
   * Revoke (best effort), then forget a saved server and its token. Removing the active server
   * leaves the app in the no-server phase. Throws ServerStorageError (E9) if the list could not
   * be written; the token is deleted anyway.
   */
  removeServer: (serverId: string) => Promise<void>;
}

let opening = false;

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'booting',
  token: null,
  tokenServerId: null,
  notice: null,

  bootstrap: async (activeServerId) => {
    const token = activeServerId === null ? null : await getToken(activeServerId);
    if (token !== null && activeServerId !== null) {
      set({ status: 'signedIn', token, tokenServerId: activeServerId.toLowerCase() });
      return;
    }
    set({ status: 'signedOut', token: null, tokenServerId: null });
  },

  signIn: async (auth, serverId) => {
    if (serverId === null || useServerStore.getState().activeServerId !== serverId) {
      return; // The user changed server while the request was running: drop the token.
    }
    try {
      await setToken(serverId, auth.access_token);
    } catch (error) {
      // Keep the session in memory; the user will have to sign in again after a restart.
      if (__DEV__) console.warn('[authStore] could not persist token', error);
    }
    if (useServerStore.getState().activeServerId !== serverId) {
      // The server changed while the token was being written: do not keep a token for it.
      await clearToken(serverId);
      return;
    }
    const me: MeOut = { user: auth.user, home: auth.home };
    queryClient.setQueryData(ME_QUERY_KEY, me);
    set({ status: 'signedIn', token: auth.access_token, tokenServerId: serverId });
  },

  signOut: async (notice) => {
    const serverId = get().tokenServerId ?? useServerStore.getState().activeServerId;
    // Update state first so the UI switches stacks immediately and the old token is not reused.
    set({ status: 'signedOut', token: null, tokenServerId: null, notice: notice ?? null });
    queryClient.clear();
    if (serverId) await clearToken(serverId);
  },

  openServer: async (target) => {
    const servers = useServerStore.getState();
    if (target.serverId === servers.activeServerId) {
      await servers.saveAndActivate(target); // the address may have changed
      return 'same';
    }
    if (opening) throw new Error('A server switch is already running.');
    opening = true;
    try {
      // Fail early, while nothing has changed, for what can be checked up front (E11).
      servers.assertCanActivate(target);
      let token = await getToken(target.serverId);
      let notice: AuthNotice | null = null;
      let me: MeOut | null = null;
      if (token !== null) {
        const probe = await probeSession(target.baseUrl, target.serverId, token);
        if (probe.kind === 'ok') {
          me = probe.me;
        } else if (probe.kind === 'ended') {
          await clearToken(target.serverId);
          token = null;
          const saved = servers.servers.find((s) => s.id === target.serverId);
          const name = saved?.homeName ?? displayAddress(target.baseUrl);
          notice = { message: sessionEndedNotice(name), tone: 'info' };
        }
        // unknown: keep the token; Home opens offline.
      }
      await queryClient.cancelQueries();
      const { droppedIds } = await useServerStore.getState().saveAndActivate(target);
      droppedIds.forEach((id) => void clearToken(id));
      queryClient.clear();
      if (token !== null) {
        set({ status: 'signedIn', token, tokenServerId: target.serverId, notice: null });
        if (me) {
          queryClient.setQueryData(ME_QUERY_KEY, me);
          void useServerStore.getState().setHomeName(target.serverId, me.home.name);
        }
        return 'signedIn';
      }
      set({ status: 'signedOut', token: null, tokenServerId: null, notice });
      return 'signedOut';
    } finally {
      opening = false;
    }
  },

  removeServer: async (serverId) => {
    const servers = useServerStore.getState();
    const entry = servers.servers.find((s) => s.id === serverId);
    if (!entry) return;
    const isActive = serverId === servers.activeServerId;
    const { token: heldToken, tokenServerId } = get();
    const token = isActive
      ? tokenServerId === serverId
        ? heldToken
        : null
      : await getToken(serverId);
    if (token !== null) {
      try {
        // Never send a token to an address that now answers as another server (active or not).
        const checked = await checkServer(entry.baseUrl, 5_000);
        if (checked.serverId === serverId.toLowerCase()) {
          await revokeSession(entry.baseUrl, serverId, token);
        }
      } catch {
        // Best effort: the token is deleted locally either way.
      }
    }
    await clearToken(serverId);
    if (isActive) await queryClient.cancelQueries();
    try {
      await useServerStore.getState().removeServer(serverId);
    } catch (error) {
      if (isActive) {
        await get().signOut({ message: E9, tone: 'error' });
      }
      throw error;
    }
    if (isActive) {
      set({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
      queryClient.clear();
    }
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
