// RootNavigator with the REAL stores: which screens mount, and in which order, while the user
// switches between saved servers or removes one. Login, the tabs and the splash are replaced by
// probes that log their mounts, so a flash of a wrong screen shows up as an extra entry.
import { act, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';

import { queryClient } from '../../src/api/queryClient';
import { getToken, setToken } from '../../src/auth/tokenStorage';
import RootNavigator from '../../src/navigation/RootNavigator';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse, renderWithProviders } from '../testUtils';

const mounts: string[] = [];
jest.mock('../../src/screens/LoginScreen', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: function LoginProbe() {
      useEffect(() => {
        mounts.push('Login');
        return () => void mounts.push('-Login');
      }, []);
      return <Text>login-probe</Text>;
    },
  };
});
jest.mock('../../src/navigation/MainTabs', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: function TabsProbe() {
      useEffect(() => {
        mounts.push('Tabs');
        return () => void mounts.push('-Tabs');
      }, []);
      return <Text>tabs-probe</Text>;
    },
  };
});
jest.mock('../../src/screens/SplashScreen', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: function SplashProbe() {
      useEffect(() => {
        mounts.push('Splash');
        return () => void mounts.push('-Splash');
      }, []);
      return <Text>splash-probe</Text>;
    },
  };
});

const S = {
  A: { id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', url: 'http://192.168.1.20:8000' },
  B: { id: '7d1f2a3b-1111-4222-8333-444455556666', url: 'http://192.168.1.30:8000' },
  C: { id: '9e2f3a4b-2222-4333-8444-555566667777', url: 'http://192.168.1.40:8000' },
} as const;
const USER = { id: 'u1', name: 'Asha Rao', email: 'a@x.test', phone: null, created_at: 'x' };
let endedFor = new Set<string>();

function serverOf(url: string) {
  return Object.values(S).find((s) => url.startsWith(s.url));
}

beforeEach(async () => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  mounts.length = 0;
  endedFor = new Set();
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const server = serverOf(url);
    if (!server) return apiResponse(404);
    const headers = init.headers as Record<string, string>;
    if (url.endsWith('/server-info')) {
      return apiResponse(200, {
        product: 'smart-home-server',
        api_version: 1,
        server_id: server.id,
      });
    }
    if (url.endsWith('/auth/logout')) return apiResponse(204);
    if (url.endsWith('/api/v1/me')) {
      if (!headers.Authorization || endedFor.has(server.id)) {
        return apiResponse(401, { error: { code: 'not_authenticated', message: 'x' } });
      }
      return apiResponse(200, {
        user: USER,
        home: { server_id: server.id, name: `Home ${server.id.slice(0, 2)}`, role: 'owner' },
      });
    }
    return apiResponse(404);
  }) as unknown as typeof fetch;
  const ts = '2026-12-10T10:00:00Z';
  useServerStore.setState({
    status: 'ready',
    activeServerId: S.A.id,
    servers: Object.values(S).map((s) => ({
      id: s.id,
      baseUrl: s.url,
      homeName: null,
      addedAt: ts,
      lastUsedAt: ts,
    })),
  });
  for (const s of Object.values(S)) await setToken(s.id, `tok-${s.id.slice(0, 2)}`);
  useAuthStore.setState({
    status: 'signedIn',
    token: `tok-${S.A.id.slice(0, 2)}`,
    tokenServerId: S.A.id,
    notice: null,
  });
});

afterEach(() => queryClient.clear());

const open = (key: keyof typeof S) =>
  act(async () => {
    await useAuthStore
      .getState()
      .openServer({ serverId: S[key].id, baseUrl: S[key].url, address: S[key].url } as never);
  });

describe('switching between saved servers', () => {
  it('A to B to C to A: every hop remounts the tabs, never shows Login, and at most one splash each', async () => {
    await renderWithProviders(<RootNavigator />);
    expect(await screen.findByText('tabs-probe')).toBeOnTheScreen();
    mounts.length = 0;
    for (const key of ['B', 'C', 'A'] as const) {
      await open(key);
      await waitFor(() => expect(screen.getByText('tabs-probe')).toBeOnTheScreen());
      expect(useServerStore.getState().activeServerId).toBe(S[key].id);
      expect(useAuthStore.getState()).toMatchObject({
        status: 'signedIn',
        tokenServerId: S[key].id,
      });
    }
    expect(mounts).not.toContain('Login');
    expect(mounts.filter((m) => m === 'Splash').length).toBeLessThanOrEqual(3);
    // Between two Tabs mounts the old ones unmount first: no two stacks alive together.
    let alive = 0;
    for (const m of mounts) {
      if (m === 'Tabs') alive += 1;
      if (m === '-Tabs') alive -= 1;
      expect(alive).toBeLessThanOrEqual(1);
    }
    // Nobody was signed out, so nothing was deleted from the keychain.
    for (const s of Object.values(S)) {
      await expect(getToken(s.id)).resolves.toBe(`tok-${s.id.slice(0, 2)}`);
    }
  });

  it('an ended sign-in on B: Login for B, the tabs never mount for B, and only B token is gone', async () => {
    endedFor.add(S.B.id);
    await renderWithProviders(<RootNavigator />);
    await screen.findByText('tabs-probe');
    mounts.length = 0;
    await open('B');
    expect(await screen.findByText('login-probe')).toBeOnTheScreen();
    expect(mounts.filter((m) => m === 'Tabs')).toEqual([]);
    expect(mounts.filter((m) => m === 'Login')).toEqual(['Login']);
    expect(useAuthStore.getState().notice?.message).toMatch(/sign-in to .* has ended/);
    await expect(getToken(S.B.id)).resolves.toBeNull();
    await expect(getToken(S.A.id)).resolves.not.toBeNull();
    await expect(getToken(S.C.id)).resolves.not.toBeNull();
  });

  it('a server that does not answer opens Home offline with its stored token', async () => {
    const real = globalThis.fetch as jest.Mock;
    const impl = real.getMockImplementation();
    real.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.startsWith(S.C.url)) throw new TypeError('Network request failed');
      return impl?.(url, init);
    });
    await renderWithProviders(<RootNavigator />);
    await screen.findByText('tabs-probe');
    await open('C');
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(S.C.id));
    expect(await screen.findByText('tabs-probe')).toBeOnTheScreen();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', tokenServerId: S.C.id });
    expect(mounts).not.toContain('Login');
  });
});

describe('removing the active server', () => {
  it('lands on the server page listing the other two, with no Login flash and no leftover token', async () => {
    await renderWithProviders(<RootNavigator />);
    await screen.findByText('tabs-probe');
    mounts.length = 0;
    await act(async () => {
      await useAuthStore.getState().removeServer(S.A.id);
    });
    expect(await screen.findByText('Choose a server')).toBeOnTheScreen();
    expect(screen.getByTestId(`server-row-${S.B.id}`)).toBeOnTheScreen();
    expect(screen.getByTestId(`server-row-${S.C.id}`)).toBeOnTheScreen();
    expect(screen.queryByTestId(`server-row-${S.A.id}`)).toBeNull();
    expect(mounts).not.toContain('Login');
    await expect(getToken(S.A.id)).resolves.toBeNull();
    await expect(getToken(S.B.id)).resolves.not.toBeNull();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('removing all three one after the other ends on the first-run page', async () => {
    await renderWithProviders(<RootNavigator />);
    await screen.findByText('tabs-probe');
    for (const key of ['A', 'B', 'C'] as const) {
      await act(async () => {
        await useAuthStore.getState().removeServer(S[key].id);
      });
    }
    expect(await screen.findByText('Connect your Smart Home server')).toBeOnTheScreen();
    expect(useServerStore.getState().servers).toEqual([]);
    const left = await Keychain.getAllGenericPasswordServices();
    expect(left.filter((s) => s.startsWith('smart-home.session'))).toEqual([]);
  });
});
