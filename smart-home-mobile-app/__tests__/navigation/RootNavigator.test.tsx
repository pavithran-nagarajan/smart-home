import { act, fireEvent, screen } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import RootNavigator from '../../src/navigation/RootNavigator';
import { setSession } from '../../src/auth/tokenStorage';
import { writeServers } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { bootstrapApp } from '../../src/store/bootstrap';
import { useServerStore } from '../../src/store/serverStore';
import { renderWithProviders, seedActiveServer, TEST_SERVER_ID } from '../testUtils';

const OWNER_ME: MeOut = {
  user: { id: 'u1', name: 'Asha', email: 'a@example.com', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};

async function renderNavigator() {
  return await renderWithProviders(<RootNavigator />);
}

beforeEach(() => {
  queryClient.clear();
  (Keychain as unknown as { __reset: () => void }).__reset();
  // The Dashboard fetches /me when shown; keep that request pending.
  globalThis.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
  useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
});

describe('RootNavigator phases', () => {
  it('shows the splash while the server store is booting, never Login or the server page', async () => {
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByLabelText('Loading Smart Home')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
    expect(screen.queryByText('Connect your Smart Home server')).toBeNull();
  });

  it('shows the splash while the auth store is booting', async () => {
    seedActiveServer();
    useAuthStore.setState({ status: 'booting' });
    await renderNavigator();
    expect(screen.getByLabelText('Loading Smart Home')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('shows the server page when no server is active', async () => {
    useServerStore.setState({ status: 'ready', activeServerId: null, servers: [] });
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByText('Connect your Smart Home server')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('shows Login when a server is set and the user is signed out', async () => {
    seedActiveServer();
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
    expect(screen.queryByText('Connect your Smart Home server')).toBeNull();
  });

  it('shows the Dashboard when signed in, never Login', async () => {
    seedActiveServer();
    useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID });
    await renderNavigator();
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('the signed-in stack has the Members and Account screens', async () => {
    seedActiveServer();
    useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID });
    queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    await renderNavigator();
    await fireEvent.press(screen.getByTestId('card-members'));
    expect(await screen.findByTestId('screen-members')).toBeOnTheScreen();
  });

  it('Account opens from the Dashboard card', async () => {
    seedActiveServer();
    useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID });
    queryClient.setQueryData(ME_QUERY_KEY, {
      ...OWNER_ME,
      home: { ...OWNER_ME.home, role: 'member' },
    });
    await renderNavigator();
    expect(screen.queryByTestId('card-members')).toBeNull();
    await fireEvent.press(screen.getByTestId('card-account'));
    expect(await screen.findByTestId('screen-account')).toBeOnTheScreen();
  });

  it('switches stacks when the stores change, with no navigate call', async () => {
    useServerStore.setState({ status: 'ready', activeServerId: null, servers: [] });
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByText('Connect your Smart Home server')).toBeOnTheScreen();

    await act(async () => seedActiveServer());
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();

    await act(async () =>
      useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID }),
    );
    expect(screen.getByText('Cameras')).toBeOnTheScreen();

    await act(async () =>
      useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null }),
    );
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
  });

  it('Change server on Login opens the ChangeServer page', async () => {
    seedActiveServer('http://192.168.1.20:8000');
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    await fireEvent.press(screen.getByTestId('button-change-server'));
    expect(await screen.findByText('Choose a server')).toBeOnTheScreen();
    expect(screen.getByText('Saved servers')).toBeOnTheScreen();
  });
});

describe('bootstrapApp', () => {
  const record = {
    v: 1 as const,
    activeServerId: TEST_SERVER_ID,
    servers: [
      {
        id: TEST_SERVER_ID,
        baseUrl: 'http://192.168.1.20:8000',
        homeName: null,
        addedAt: 'x',
        lastUsedAt: 'x',
      },
    ],
  };

  it('reads the servers before the token, and lands signed in without any network call', async () => {
    await writeServers(record);
    await setSession(TEST_SERVER_ID, 'stored-token');
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const getPassword = jest.mocked(Keychain).getGenericPassword;
    getPassword.mockClear();
    await bootstrapApp();
    const order = getPassword.mock.calls.map((c) => (c[0] as { service: string }).service);
    expect(order).toEqual(['smart-home.servers', 'smart-home.session']);
  });

  it('opens the Dashboard-ready state for a saved server and token', async () => {
    await writeServers(record);
    await setSession(TEST_SERVER_ID, 'stored-token');
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await bootstrapApp();
    expect(useServerStore.getState()).toMatchObject({
      status: 'ready',
      activeServerId: TEST_SERVER_ID,
    });
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'stored-token' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a first run ends on the server page phase', async () => {
    await bootstrapApp();
    expect(useServerStore.getState()).toMatchObject({ status: 'ready', activeServerId: null });
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('a token for another server is dropped', async () => {
    await writeServers(record);
    await setSession('7d1f2a3b-1111-4222-8333-444455556666', 'other');
    await bootstrapApp();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });
});
