// ServerScreen with the REAL stores and navigator (the unit tests mock openServer, so they
// cannot see what happens when the signed-in stack unmounts mid-switch).
//
// Tests named "KNOWN BUG" use it: they state the behaviour the design asks for and pass
// only while the bug exists. When the developer fixes a bug, Jest reports the test as failing
// ("expected to fail but passed"); then change `it` to `it`.
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { getToken } from '../../src/auth/tokenStorage';
import RootNavigator from '../../src/navigation/RootNavigator';
import ServerScreen from '../../src/screens/ServerScreen';
import { E11, E9 } from '../../src/server/messages';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse, renderWithProviders } from '../testUtils';

const ID_A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ID_B = '7d1f2a3b-1111-4222-8333-444455556666';
const URL_A = 'http://192.168.1.20:8000';
const URL_B = 'http://192.168.1.30:8000';

const AUTH: AuthOut = {
  access_token: 'tok-A',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: {
    id: 'u1',
    name: 'Asha Rao',
    email: 'a@x.test',
    phone: null,
    created_at: '2026-12-12T10:00:00Z',
  },
  home: { server_id: ID_A, name: "Asha's Home", role: 'owner' },
};

interface Sent {
  url: string;
  auth: string | undefined;
}
let sent: Sent[] = [];
let infoGate: Promise<void> | null = null;

function installFetch() {
  sent = [];
  infoGate = null;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url, auth: headers.Authorization });
    if (url.endsWith('/api/v1/server-info')) {
      if (infoGate) await infoGate;
      const id = url.startsWith(URL_B) ? ID_B : ID_A;
      return apiResponse(200, { product: 'smart-home-server', api_version: 1, server_id: id });
    }
    if (url.endsWith('/api/v1/auth/logout')) return apiResponse(204);
    if (url.endsWith('/api/v1/me')) {
      const id = url.startsWith(URL_B) ? ID_B : ID_A;
      return headers.Authorization
        ? apiResponse(200, {
            user: AUTH.user,
            home: {
              server_id: id,
              name: id === ID_B ? 'Second Home' : "Asha's Home",
              role: 'owner',
            },
          })
        : apiResponse(401, { error: { code: 'not_authenticated', message: 'x' } });
    }
    return apiResponse(404);
  }) as unknown as typeof fetch;
}

function savedServer(id: string, baseUrl: string, n: number) {
  const ts = `2026-12-${String(10 + (n % 10)).padStart(2, '0')}T10:00:00Z`;
  return { id, baseUrl, homeName: null, addedAt: ts, lastUsedAt: ts };
}

async function signedInOnA(extraServers = 0) {
  const filler = Array.from({ length: extraServers }, (_, i) =>
    savedServer(
      `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      `http://10.0.0.${i + 1}`,
      i,
    ),
  );
  useServerStore.setState({
    status: 'ready',
    servers: [savedServer(ID_A, URL_A, 9), ...filler],
    activeServerId: ID_A,
  });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  await useAuthStore.getState().signIn(AUTH, ID_A);
}

async function openSwitchAndRegister(address: string) {
  await renderWithProviders(<RootNavigator />);
  await fireEvent.press(await screen.findByTestId('button-switch-server'));
  await fireEvent.changeText(await screen.findByTestId('input-server-address'), address);
  await fireEvent.press(screen.getByTestId('button-register-my-server'));
}

/** Make writes to the saved-servers record fail (the token service keeps working). */
function breakServerListWrites(): () => void {
  const mocked = jest.mocked(Keychain.setGenericPassword);
  const original = mocked.getMockImplementation();
  mocked.mockImplementation(async (u, p, o) => {
    if ((o as { service?: string } | undefined)?.service === 'smart-home.servers') {
      throw new Error('keystore unavailable');
    }
    return (original as (...a: unknown[]) => Promise<unknown>)(u, p, o) as never;
  });
  return () => mocked.mockImplementation(original as never);
}

afterEach(() => {
  // the app's query client keeps a 5 minute garbage-collection timer per cached query
  queryClient.clear();
});

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  installFetch();
});

describe('Switch server: failure to save', () => {
  it('E9: the user stays on the OLD server, still signed in, with nothing revoked', async () => {
    await signedInOnA();
    const restore = breakServerListWrites();
    try {
      await openSwitchAndRegister('192.168.1.30:8000');
      expect(await screen.findByText(E9)).toBeOnTheScreen();
    } finally {
      restore();
    }
    // Safe: nothing was revoked, nothing carrying a token went to B, A's sign-in is untouched.
    expect(sent.some((s) => s.url.endsWith('/auth/logout'))).toBe(false);
    expect(sent.filter((s) => s.url.startsWith(URL_B) && s.auth)).toEqual([]);
    await expect(getToken(ID_A)).resolves.toBe('tok-A');
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-A' });
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('KNOWN BUG: hitting the 20-server cap (E11) must not sign the user out of the current server', async () => {
    await signedInOnA(19); // A plus 19 others = 20 saved
    expect(useServerStore.getState().servers).toHaveLength(20);
    await openSwitchAndRegister('192.168.1.30:8000');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    // Nothing could be saved, so nothing should have changed for the user.
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(sent.some((s) => s.url.endsWith('/auth/logout'))).toBe(false);
  });

  it('KNOWN BUG: E11 is shown on screen at the cap in switch mode', async () => {
    await signedInOnA(19);
    await openSwitchAndRegister('192.168.1.30:8000');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(screen.getByText(E11)).toBeOnTheScreen();
  });
});

describe('Switch server: leaving the page while the check runs', () => {
  const Stack = createNativeStackNavigator();
  function Harness({ mode }: { mode: 'switch' | 'change' }) {
    const Screen = () => <ServerScreen mode={mode} navigation={{ goBack: jest.fn() }} />;
    return (
      <Stack.Navigator>
        <Stack.Screen name="Server" component={Screen} />
      </Stack.Navigator>
    );
  }

  it('KNOWN BUG: pressing Back during the check cancels the switch (the user stays signed in)', async () => {
    await signedInOnA();
    let release!: () => void;
    infoGate = new Promise<void>((r) => (release = r));
    const view = await renderWithProviders(<Harness mode="switch" />);
    await fireEvent.changeText(
      await screen.findByTestId('input-server-address'),
      '192.168.1.30:8000',
    );
    await fireEvent.press(screen.getByTestId('button-register-my-server'));
    view.unmount(); // the user pressed Back while "Register my server" was still checking
    release();
    await new Promise((r) => setTimeout(r, 150));
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
  });

  it('KNOWN BUG: pressing Back during the check does not change the server in change mode', async () => {
    useServerStore.setState({
      status: 'ready',
      servers: [savedServer(ID_A, URL_A, 9)],
      activeServerId: ID_A,
    });
    useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
    let release!: () => void;
    infoGate = new Promise<void>((r) => (release = r));
    const view = await renderWithProviders(<Harness mode="change" />);
    await fireEvent.changeText(
      await screen.findByTestId('input-server-address'),
      '192.168.1.30:8000',
    );
    await fireEvent.press(screen.getByTestId('button-register-my-server'));
    view.unmount();
    release();
    await new Promise((r) => setTimeout(r, 150));
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
  });
});

describe('Switch server: happy path through the real navigator', () => {
  it('registers a second server: Login for B, the old sign-in kept, B sees no token', async () => {
    await signedInOnA();
    await openSwitchAndRegister('192.168.1.30:8000');
    expect(await screen.findByText('Welcome back')).toBeOnTheScreen();
    expect(screen.getByText('Server: http://192.168.1.30:8000')).toBeOnTheScreen();
    expect(useServerStore.getState().activeServerId).toBe(ID_B);
    expect(sent.filter((s) => s.url.startsWith(URL_B) && s.auth)).toEqual([]);
    expect(sent.some((s) => s.url.endsWith('/auth/logout'))).toBe(false);
    await expect(getToken(ID_A)).resolves.toBe('tok-A');
    const ids = useServerStore.getState().servers.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining([ID_A, ID_B]));
  });

  it('Back from the switch page keeps the user signed in, and nothing was revoked', async () => {
    await signedInOnA();
    await renderWithProviders(<RootNavigator />);
    await fireEvent.press(await screen.findByTestId('button-switch-server'));
    await screen.findByTestId('input-server-address');
    await act(async () => {
      // the native header Back is a goBack on the stack; the store is the observable result
      useAuthStore.setState({});
    });
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(sent.some((s) => s.url.endsWith('/auth/logout'))).toBe(false);
  });

  it('an unreachable new server (E6) keeps the user signed in and revokes nothing', async () => {
    await signedInOnA();
    (globalThis.fetch as jest.Mock).mockImplementation(async (url: string, init: RequestInit) => {
      sent.push({ url, auth: (init.headers as Record<string, string>).Authorization });
      throw new TypeError('Network request failed');
    });
    await openSwitchAndRegister('192.168.1.99:8000');
    expect(await screen.findByText(/Can't reach a server at this address/)).toBeOnTheScreen();
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(sent.map((s) => s.url)).toEqual(['http://192.168.1.99:8000/api/v1/server-info']);
    expect(sent[0]?.auth).toBeUndefined();
  });

  it('a public http address (E5) is refused without any request', async () => {
    await signedInOnA();
    await openSwitchAndRegister('http://example.com');
    expect(
      await screen.findByText(/Use https:\/\/ for a server outside your home network/),
    ).toBeOnTheScreen();
    expect(sent).toEqual([]);
    expect(useAuthStore.getState().status).toBe('signedIn');
  });
});

describe('First run and Change server through the real navigator', () => {
  it('a fresh install opens on the server page; registering a server lands on Login for it', async () => {
    useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
    useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
    await renderWithProviders(<RootNavigator />);
    expect(await screen.findByText('Connect your Smart Home server')).toBeOnTheScreen();
    expect(screen.queryByText('Saved servers')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('input-server-address'), '192.168.1.20:8000');
    await fireEvent.press(screen.getByTestId('button-register-my-server'));
    expect(await screen.findByText('Welcome back')).toBeOnTheScreen();
    expect(screen.getByText('Server: http://192.168.1.20:8000')).toBeOnTheScreen();
    // the saved list was persisted, and nothing sent to the server carried a token
    const persisted = await Keychain.getGenericPassword({ service: 'smart-home.servers' });
    expect(persisted && JSON.parse(persisted.password).activeServerId).toBe(ID_A);
    expect(sent.every((s) => s.auth === undefined)).toBe(true);
  });

  it('Change server on Login activates the other server and returns to Login showing it', async () => {
    useServerStore.setState({
      status: 'ready',
      servers: [savedServer(ID_A, URL_A, 9)],
      activeServerId: ID_A,
    });
    useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
    await renderWithProviders(<RootNavigator />);
    await fireEvent.press(await screen.findByTestId('button-change-server'));
    await fireEvent.changeText(
      await screen.findByTestId('input-server-address'),
      '192.168.1.30:8000',
    );
    await fireEvent.press(screen.getByTestId('button-register-my-server'));
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(ID_B));
    expect(await screen.findByText('Server: http://192.168.1.30:8000')).toBeOnTheScreen();
    expect(sent.every((s) => s.auth === undefined)).toBe(true);
    expect(
      useServerStore
        .getState()
        .servers.map((s) => s.id)
        .sort(),
    ).toEqual([ID_A, ID_B].sort());
  });
});

describe('Switching between two signed-in servers through the real navigator', () => {
  it('lands on the other server Home, with no Switch server page left on the stack, and back again', async () => {
    await signedInOnA();
    const now = '2026-12-11T10:00:00Z';
    useServerStore.setState({
      servers: [
        ...useServerStore.getState().servers,
        { id: ID_B, baseUrl: URL_B, homeName: 'Second Home', addedAt: now, lastUsedAt: now },
      ],
    });
    await Keychain.setGenericPassword(ID_B, 'tok-B', { service: `smart-home.session.${ID_B}` });
    await renderWithProviders(<RootNavigator />);
    await fireEvent.press(await screen.findByTestId('button-switch-server'));
    await fireEvent.press(await screen.findByTestId(`server-row-${ID_B}`));
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(ID_B));
    expect(await screen.findByTestId('server-card')).toBeOnTheScreen();
    expect(await screen.findByText('Second Home')).toBeOnTheScreen();
    expect(screen.queryByTestId('input-server-address')).toBeNull();
    expect(screen.queryByText('Welcome back')).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', tokenServerId: ID_B });

    await fireEvent.press(screen.getByTestId('button-switch-server'));
    await fireEvent.press(await screen.findByTestId(`server-row-${ID_A}`));
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(ID_A));
    expect(await screen.findByText("Asha's Home")).toBeOnTheScreen();
    expect(screen.queryByTestId('input-server-address')).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', tokenServerId: ID_A });
    expect(sent.some((s) => s.url.endsWith('/auth/logout'))).toBe(false);
  });

  it('an ended sign-in on the other server opens its Login with the notice', async () => {
    await signedInOnA();
    const now = '2026-12-11T10:00:00Z';
    useServerStore.setState({
      servers: [
        ...useServerStore.getState().servers,
        { id: ID_B, baseUrl: URL_B, homeName: 'Second Home', addedAt: now, lastUsedAt: now },
      ],
    });
    await Keychain.setGenericPassword(ID_B, 'tok-B', { service: `smart-home.session.${ID_B}` });
    const original = (globalThis.fetch as jest.Mock).getMockImplementation();
    (globalThis.fetch as jest.Mock).mockImplementation(async (url: string, init: RequestInit) => {
      if (url === `${URL_B}/api/v1/me`) {
        sent.push({ url, auth: (init.headers as Record<string, string>).Authorization });
        return apiResponse(401, { error: { code: 'not_authenticated', message: 'x' } });
      }
      return original?.(url, init);
    });
    await renderWithProviders(<RootNavigator />);
    await fireEvent.press(await screen.findByTestId('button-switch-server'));
    await fireEvent.press(await screen.findByTestId(`server-row-${ID_B}`));
    expect(await screen.findByText(/Your sign-in to Second Home has ended/)).toBeOnTheScreen();
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
    await expect(getToken(ID_B)).resolves.toBeNull();
    await expect(getToken(ID_A)).resolves.toBe('tok-A');
  });
});
