import * as FileSystem from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Keychain from 'react-native-keychain';

import { queryClient } from '../../src/api/queryClient';
import { getToken, setToken } from '../../src/auth/tokenStorage';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { useAuthStore } from '../../src/store/authStore';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { useServerStore } from '../../src/store/serverStore';
import { resetStoresReady, trackStoresReady } from '../../src/store/storesReady';
import { TEST_SERVER_ID } from '../testUtils';

// Races around the app lock (tester). The real stores are used; only the phone (biometrics,
// keychain, files, network) is faked.
const LA = LocalAuthentication as unknown as {
  __reset: () => void;
  __setLevel: (value: number) => void;
  authenticateAsync: jest.Mock;
};

const OTHER_ID = '7d1f2a3b-1111-4222-8333-444455556666';
const A_URL = 'http://192.168.1.20:8000';
const B_URL = 'http://192.168.1.30:8000';
const NOW = '2026-12-13T10:00:00Z';
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const lock = () => useAppLockStore.getState();

function seedTwoServers() {
  useServerStore.setState({
    status: 'ready',
    activeServerId: TEST_SERVER_ID,
    servers: [
      { id: TEST_SERVER_ID, baseUrl: A_URL, homeName: 'Home A', addedAt: NOW, lastUsedAt: NOW },
      { id: OTHER_ID, baseUrl: B_URL, homeName: 'Home B', addedAt: NOW, lastUsedAt: NOW },
    ],
  });
}

const realSignOutEverywhere = useAuthStore.getState().signOutEverywhere;

beforeEach(async () => {
  useAuthStore.setState({ signOutEverywhere: realSignOutEverywhere });
  (Keychain as unknown as { __reset: () => void }).__reset();
  LA.__reset();
  jest.clearAllMocks();
  queryClient.clear();
  resetStoresReady();
  trackStoresReady(Promise.resolve());
  seedTwoServers();
  useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null, notice: null });
  await setToken(TEST_SERVER_ID, 'tok-A');
  await setToken(OTHER_ID, 'tok-B');
  await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
  useAppLockStore.setState({
    phase: 'unlocked',
    everUnlocked: true,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
    pendingOffer: false,
  });
  usePreferencesStore.setState({
    status: 'ready',
    appLockEnabled: true,
    appLockOffered: true,
    saveFailed: false,
  });
  // No network: revoke attempts fail quietly.
  globalThis.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof fetch;
});

afterEach(() => queryClient.clear());

describe('lock prompt while a server switch is in progress', () => {
  /** A fetch whose first call (the probe of server B) is held until `release` is called. */
  function holdProbe() {
    let release: (body: unknown) => void = () => undefined;
    globalThis.fetch = jest.fn((url: string) => {
      if (url.startsWith(B_URL) && url.endsWith('/api/v1/me')) {
        return new Promise((resolve) => {
          release = (body) =>
            resolve({
              ok: true,
              status: 200,
              headers: { get: () => null },
              json: async () => body,
            });
        });
      }
      return Promise.reject(new TypeError('Network request failed'));
    }) as unknown as typeof fetch;
    return (body: unknown) => release(body);
  }

  const ME_B = {
    user: { id: 'u1', name: 'A', email: 'a@x.test', phone: null, created_at: 'x' },
    home: { server_id: OTHER_ID, name: 'Home B', role: 'owner' },
  };

  it('a resume lock during the probe leaves the switch to finish behind the lock', async () => {
    const release = holdProbe();
    const opening = useAuthStore.getState().openServer({ serverId: OTHER_ID, baseUrl: B_URL });
    await flush();
    lock().onAppState('background', 1_000);
    let finishPrompt: (value: unknown) => void = () => undefined;
    LA.authenticateAsync.mockImplementationOnce(
      () => new Promise((resolve) => (finishPrompt = resolve)),
    );
    lock().onAppState('active', 1_000 + 61_000);
    await flush();
    expect(lock().phase).toBe('locked');
    release(ME_B);
    await expect(opening).resolves.toBe('signedIn');
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', tokenServerId: OTHER_ID });
    expect(lock().phase).toBe('locked'); // the switch did not unlock anything
    finishPrompt({ success: false, error: 'user_cancel' }); // leave no prompt hanging
    await flush();
  });

  it('fingerprints removed during a switch must not end up signed in on the new server', async () => {
    const release = holdProbe();
    const opening = useAuthStore.getState().openServer({ serverId: OTHER_ID, baseUrl: B_URL });
    await flush();
    // The phone's fingerprints are removed while the probe is in flight, then the user returns.
    LA.__setLevel(0);
    lock().onAppState('background', 1_000);
    lock().onAppState('active', 1_000 + 5_000); // quiet check on a quick return
    await flush();
    await flush();
    release(ME_B);
    await opening;
    await flush();
    // Expected: every saved server is signed out and no token is left anywhere.
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(useAuthStore.getState().token).toBeNull();
  });
});

describe('enabling the lock', () => {
  it('two quick taps on the switch open one prompt, not two', async () => {
    const resolvers: ((value: unknown) => void)[] = [];
    LA.authenticateAsync.mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve)),
    );
    useAppLockStore.setState({ phase: 'off' });
    usePreferencesStore.setState({ appLockEnabled: false });
    const first = lock().enable();
    const second = lock().enable(); // before the first has reached the prompt
    await flush();
    const prompts = resolvers.length;
    resolvers.forEach((resolve) => resolve({ success: true }));
    await Promise.all([first, second]);
    expect(prompts).toBe(1);
  });

  it('reports failed and stays off when the setting cannot be saved', async () => {
    const fs = FileSystem as unknown as { __failures: { move: boolean } };
    LA.authenticateAsync.mockResolvedValue({ success: true });
    useAppLockStore.setState({ phase: 'off' });
    usePreferencesStore.setState({ appLockEnabled: false });
    fs.__failures.move = true;
    try {
      await expect(lock().enable()).resolves.toBe('failed');
    } finally {
      fs.__failures.move = false;
    }
    expect(lock().phase).toBe('off');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
  });

  it('a cancelled prompt leaves lock, screen privacy and preferences untouched', async () => {
    LA.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' });
    useAppLockStore.setState({ phase: 'off' });
    usePreferencesStore.setState({ appLockEnabled: false });
    await expect(lock().enable()).resolves.toBe('cancelled');
    expect(lock().phase).toBe('off');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(lock().prompting).toBe(false);
  });

  it('a prompt that throws counts as failed and leaves the lock off', async () => {
    LA.authenticateAsync.mockRejectedValue(new Error('native crash'));
    useAppLockStore.setState({ phase: 'off' });
    usePreferencesStore.setState({ appLockEnabled: false });
    await expect(lock().enable()).resolves.toBe('failed');
    expect(lock().phase).toBe('off');
    expect(lock().prompting).toBe(false);
  });

  it('background events during the confirm prompt neither lock nor cover', async () => {
    let finish: (value: unknown) => void = () => undefined;
    LA.authenticateAsync.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    useAppLockStore.setState({ phase: 'off' });
    usePreferencesStore.setState({ appLockEnabled: false });
    const pending = lock().enable();
    await flush();
    lock().onAppState('background', 0);
    lock().onAppState('active', 500_000);
    finish({ success: true });
    await expect(pending).resolves.toBe('enabled');
    expect(lock()).toMatchObject({ phase: 'unlocked', covered: false });
  });
});

describe('fingerprints removed', () => {
  it('two simultaneous triggers sign out once', async () => {
    const spy = jest.fn(async () => undefined);
    useAuthStore.setState({ signOutEverywhere: spy });
    LA.__setLevel(0);
    lock().onAppState('background', 0);
    lock().onAppState('active', 1_000);
    lock().onAppState('background', 2_000);
    lock().onAppState('active', 3_000);
    await flush();
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('deletes every saved server token and turns the lock and privacy off', async () => {
    LA.__setLevel(0);
    lock().onAppState('background', 0);
    lock().onAppState('active', 1_000);
    await flush();
    await flush();
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    await expect(getToken(OTHER_ID)).resolves.toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    expect(useAuthStore.getState().notice?.message).toMatch(/Fingerprint unlock was turned off/);
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(lock().phase).toBe('off');
  });

  it('still signs out when every revoke call fails (network drop)', async () => {
    LA.__setLevel(0);
    LA.__setLevel(0);
    lock().onAppState('background', 0);
    lock().onAppState('active', 100_000);
    await flush();
    await flush();
    await expect(getToken(OTHER_ID)).resolves.toBeNull();
    expect(lock().phase).toBe('off');
  });
});
