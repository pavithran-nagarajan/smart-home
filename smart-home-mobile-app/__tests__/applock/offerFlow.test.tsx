import { act } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import { Alert } from 'react-native';
import * as Keychain from 'react-native-keychain';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { setToken } from '../../src/auth/tokenStorage';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { requestOfferAfterSignIn } from '../../src/applock/useAppLockOffer';
import RootNavigator from '../../src/navigation/RootNavigator';
import { useAuthStore } from '../../src/store/authStore';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { useServerStore } from '../../src/store/serverStore';
import { renderWithProviders, TEST_SERVER_ID } from '../testUtils';

// The one-time offer through the real navigator and stores (design 004, 4.8).
const fs = FileSystem as unknown as { __reset: () => void; __files: Map<string, string> };
const LA = LocalAuthentication as unknown as {
  __reset: () => void;
  __setLevel: (value: number) => void;
};

const OTHER_ID = '7d1f2a3b-1111-4222-8333-444455556666';
const NOW = '2026-12-13T10:00:00Z';
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: null,
  user: { id: 'u1', name: 'Asha', email: 'a@x.test', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};

let alertSpy: jest.SpyInstance;

beforeEach(async () => {
  fs.__reset();
  LA.__reset();
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  globalThis.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
  useServerStore.setState({
    status: 'ready',
    activeServerId: TEST_SERVER_ID,
    servers: [
      {
        id: TEST_SERVER_ID,
        baseUrl: 'http://192.168.1.20:8000',
        homeName: 'A',
        addedAt: NOW,
        lastUsedAt: NOW,
      },
      {
        id: OTHER_ID,
        baseUrl: 'http://192.168.1.30:8000',
        homeName: 'B',
        addedAt: NOW,
        lastUsedAt: NOW,
      },
    ],
  });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
  usePreferencesStore.setState({ status: 'ready', appLockEnabled: false, appLockOffered: false });
  useAppLockStore.setState({
    phase: 'off',
    everUnlocked: true,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
    pendingOffer: false,
  });
  await setToken(OTHER_ID, 'tok-B');
});

afterEach(() => {
  jest.restoreAllMocks();
  queryClient.clear();
});

async function loginOnce() {
  await act(async () => {
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    requestOfferAfterSignIn();
    await flush();
    await flush();
  });
}

describe('the fingerprint offer through the real navigator', () => {
  it('is shown once after a password sign-in and never again after "Not now"', async () => {
    await renderWithProviders(<RootNavigator />);
    await loginOnce();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => buttons.find((b) => b.text === 'Not now')?.onPress?.());
    expect(usePreferencesStore.getState().appLockOffered).toBe(true);
    expect(JSON.parse(fs.__files.get('file:///document/preferences.json') ?? '{}')).toMatchObject({
      appLock: { enabled: false, offered: true },
    });

    await act(async () => {
      await useAuthStore.getState().signOut();
    });
    await loginOnce();
    expect(alertSpy).toHaveBeenCalledTimes(1); // still only the first
  });

  it('is not shown after opening a saved server with a stored sign-in', async () => {
    useAuthStore.setState({ status: 'signedIn', token: 'tok-1', tokenServerId: TEST_SERVER_ID });
    await renderWithProviders(<RootNavigator />);
    await act(async () => {
      globalThis.fetch = jest.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ user: AUTH.user, home: { ...AUTH.home, server_id: OTHER_ID } }),
      })) as unknown as typeof fetch;
      await useAuthStore
        .getState()
        .openServer({ serverId: OTHER_ID, baseUrl: 'http://192.168.1.30:8000' });
      await flush();
      await flush();
    });
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('is not shown when the lock is already on', async () => {
    useAppLockStore.setState({ phase: 'unlocked' });
    usePreferencesStore.setState({ appLockEnabled: true });
    await renderWithProviders(<RootNavigator />);
    await loginOnce();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
  });

  it('is not shown on a phone without a fingerprint, and is offered after one is added', async () => {
    LA.__setLevel(1); // screen lock only
    await renderWithProviders(<RootNavigator />);
    await loginOnce();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(usePreferencesStore.getState().appLockOffered).toBe(false);
    await act(async () => {
      await useAuthStore.getState().signOut();
    });
    LA.__setLevel(3);
    await loginOnce();
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a login that lands on another server because the user switched shows no offer', async () => {
    await renderWithProviders(<RootNavigator />);
    await act(async () => {
      useServerStore.setState({ activeServerId: OTHER_ID }); // the user changed server mid-request
      await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
      requestOfferAfterSignIn();
      await flush();
    });
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
  });
});
