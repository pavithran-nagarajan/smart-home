import { create } from 'zustand';

import { setAuthHooks } from '../api/client';
import { ME_QUERY_KEY } from '../api/me';
import { queryClient } from '../api/queryClient';
import type { AuthOut, MeOut } from '../api/types';
import { clearToken, getToken, setToken } from '../auth/tokenStorage';

export type AuthStatus = 'booting' | 'signedOut' | 'signedIn';

export interface AuthState {
  status: AuthStatus;
  token: string | null;
  /** Read the token from the keychain. A failed read counts as signed out. */
  bootstrap: () => Promise<void>;
  /** Save the token, mark signed in and seed the ['me'] query. */
  signIn: (auth: AuthOut) => Promise<void>;
  /** Clear the keychain and the query cache, then mark signed out. */
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: 'booting',
  token: null,

  bootstrap: async () => {
    const token = await getToken();
    set(token ? { status: 'signedIn', token } : { status: 'signedOut', token: null });
  },

  signIn: async (auth) => {
    try {
      await setToken(auth.access_token);
    } catch (error) {
      // Keep the session in memory; the user will have to sign in again after a restart.
      if (__DEV__) console.warn('[authStore] could not persist token', error);
    }
    const me: MeOut = { user: auth.user, homes: [auth.home] };
    queryClient.setQueryData(ME_QUERY_KEY, me);
    set({ status: 'signedIn', token: auth.access_token });
  },

  signOut: async () => {
    // Update state first so the UI switches stacks immediately and the old token is not reused.
    set({ status: 'signedOut', token: null });
    queryClient.clear();
    await clearToken();
  },
}));

// Let the API client read the token and sign out on 401 without importing this store.
setAuthHooks({
  getToken: () => useAuthStore.getState().token,
  onUnauthorized: () => {
    void useAuthStore.getState().signOut();
  },
});
