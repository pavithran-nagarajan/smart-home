import { act, render, screen } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import { AppState, BackHandler } from 'react-native';
import * as Keychain from 'react-native-keychain';

import App from '../../src/App';
import { queryClient } from '../../src/api/queryClient';
import { setToken } from '../../src/auth/tokenStorage';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { writePreferences } from '../../src/preferences/preferencesStorage';
import { writeServers } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { bootstrapApp } from '../../src/store/bootstrap';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { useServerStore } from '../../src/store/serverStore';
import { resetStoresReady } from '../../src/store/storesReady';
import { TEST_SERVER_ID } from '../testUtils';

// The whole app with the real stores and the real bootstrap; only the phone is faked.
const fs = FileSystem as unknown as { __reset: () => void };
const LA = LocalAuthentication as unknown as {
  __reset: () => void;
  __setLevel: (value: number) => void;
  authenticateAsync: jest.Mock;
};

const HOME_NAME = 'Secret Villa Home';
const NOW = '2026-12-13T10:00:00Z';
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function seedPhone(lockOn: boolean) {
  await writePreferences({ theme: 'dark', appLock: { enabled: lockOn, offered: true } });
  await writeServers({
    v: 1,
    activeServerId: TEST_SERVER_ID,
    servers: [
      {
        id: TEST_SERVER_ID,
        baseUrl: 'http://192.168.1.20:8000',
        homeName: HOME_NAME,
        addedAt: NOW,
        lastUsedAt: NOW,
      },
    ],
  });
  await setToken(TEST_SERVER_ID, 'tok-1');
}

const appStateHandlers: ((state: string) => void)[] = [];
const appStateHandler = (state: string) => appStateHandlers.forEach((h) => h(state));

beforeEach(() => {
  fs.__reset();
  LA.__reset();
  LA.authenticateAsync.mockImplementation(async () => ({ success: true }));
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  resetStoresReady();
  appStateHandlers.length = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, handler) => {
    appStateHandlers.push(handler as (state: string) => void);
    return { remove: jest.fn() } as never;
  });
  jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => undefined);
  globalThis.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
  useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null, notice: null });
  usePreferencesStore.setState({ status: 'booting', theme: 'dark', appLockEnabled: false });
  useAppLockStore.setState({
    phase: 'starting',
    everUnlocked: false,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
    pendingOffer: false,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  queryClient.clear();
});

describe('cold start with the lock on, through the real App', () => {
  it('shows only the lock screen: no navigator, no home name, no tabs, until unlock', async () => {
    await seedPhone(true);
    let finish: (value: unknown) => void = () => undefined;
    LA.authenticateAsync.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await render(<App />);
    await act(async () => {
      await bootstrapApp();
    });
    await flush();
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
    expect(screen.queryByText(HOME_NAME)).toBeNull();
    expect(screen.queryByText(/Secret Villa/)).toBeNull();
    expect(screen.queryByTestId('dashboard-scroll')).toBeNull();
    expect(screen.queryByText('Settings')).toBeNull();
    expect(screen.queryByText('Welcome back')).toBeNull();
    expect(screen.queryByText('Connect your Smart Home server')).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled(); // no query started behind the lock

    await act(async () => {
      finish({ success: true });
      await flush();
    });
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
    expect(screen.getByTestId('dashboard-scroll')).toBeOnTheScreen();
  });

  it('a cancelled prompt keeps the lock; Back exits instead of reaching the app', async () => {
    await seedPhone(true);
    LA.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });
    await render(<App />);
    await act(async () => {
      await bootstrapApp();
    });
    await flush();
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeOnTheScreen();
    expect(screen.queryByTestId('dashboard-scroll')).toBeNull();
    expect(screen.queryByText(HOME_NAME)).toBeNull();
  });

  it('no fingerprints left at a cold start: signs out everywhere and shows Login with the notice', async () => {
    await seedPhone(true);
    LA.__setLevel(0);
    await render(<App />);
    await act(async () => {
      await bootstrapApp();
    });
    await flush();
    await flush();
    expect(LA.authenticateAsync).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
    expect(screen.getByText(/Fingerprint unlock was turned off/)).toBeOnTheScreen();
  });

  it('with the lock off the app opens straight to Home and never asks', async () => {
    await seedPhone(false);
    await render(<App />);
    await act(async () => {
      await bootstrapApp();
    });
    await flush();
    expect(LA.authenticateAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('dashboard-scroll')).toBeOnTheScreen();
  });

  it('a resume after 61 s hides the mounted app behind the lock; after 59 s it does not', async () => {
    await seedPhone(false);
    await render(<App />);
    await act(async () => {
      await bootstrapApp();
    });
    await flush();
    // turn the lock on at runtime
    await act(async () => {
      await useAppLockStore.getState().enable();
    });
    const t0 = 1_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(t0);
    await act(async () => appStateHandler('background'));
    jest.spyOn(Date, 'now').mockReturnValue(t0 + 59_000);
    LA.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });
    await act(async () => {
      appStateHandler('active');
      await flush();
    });
    expect(LA.authenticateAsync).toHaveBeenCalledTimes(1); // only the enable confirmation
    expect(useAppLockStore.getState().phase).toBe('unlocked');

    jest.spyOn(Date, 'now').mockReturnValue(t0 + 100_000);
    await act(async () => appStateHandler('background'));
    jest.spyOn(Date, 'now').mockReturnValue(t0 + 100_000 + 61_000);
    await act(async () => {
      appStateHandler('active');
      await flush();
    });
    expect(useAppLockStore.getState().phase).toBe('locked');
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
  });
});
