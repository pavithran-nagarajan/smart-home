import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut, MeOut } from '../../src/api/types';
import DashboardScreen from '../../src/screens/DashboardScreen';
import { getToken, setToken } from '../../src/auth/tokenStorage';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders } from '../testUtils';

const ME: MeOut = {
  user: {
    id: 'u1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: null,
    created_at: '2026-12-12T10:00:00Z',
  },
  homes: [{ id: 'h1', name: "Asha's Home", role: 'owner' }],
};

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: ME.user,
  home: ME.homes[0],
};

const fetchMock = jest.fn();

/** Like the real navigator: the Dashboard is unmounted as soon as the user is signed out. */
function Harness() {
  const status = useAuthStore((state) => state.status);
  return status === 'signedIn' ? <DashboardScreen /> : null;
}
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  useAuthStore.setState({ status: 'signedIn', token: 'tok-1' });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => alertSpy.mockRestore());

function pressAlertButton(text: string) {
  const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
  const button = buttons.find((b) => b.text === text);
  return act(async () => {
    button?.onPress?.();
  });
}

describe('DashboardScreen', () => {
  it('shows the welcome line, home name and three Coming soon cards from seeded data', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Welcome, Asha Rao')).toBeOnTheScreen();
    expect(screen.getByText("Asha's Home")).toBeOnTheScreen();
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.getByText('Door sensors')).toBeOnTheScreen();
    expect(screen.getByText('Recent alerts')).toBeOnTheScreen();
    expect(screen.getAllByText('Coming soon')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Logout' })).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled(); // fresh seeded data, no refetch
  });

  it('shows a skeleton while loading, then the data', async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderWithProviders(<Harness />);
    expect(screen.getByLabelText('Loading your home')).toBeOnTheScreen();
    expect(screen.queryByText(/Welcome, /)).toBeNull();
    expect(screen.getAllByText('Coming soon')).toHaveLength(3);

    await act(async () => resolve(apiResponse(200, ME)));
    expect(await screen.findByText('Welcome, Asha Rao')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading your home')).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test.example/api/v1/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
  });

  it('shows an offline banner with Retry, still renders the cards, and recovers', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    expect(screen.getAllByText('Coming soon')).toHaveLength(3);
    expect(useAuthStore.getState().status).toBe('signedIn');

    fetchMock.mockResolvedValueOnce(apiResponse(200, ME));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Welcome, Asha Rao')).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();
  });

  it('keeps showing cached data if a refetch fails', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Welcome, Asha Rao')).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();
  });

  it('signs out when the server answers 401', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
    );
    await renderWithProviders(<Harness />);
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
  });

  it('asks for confirmation before logging out, and Cancel does nothing', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Logout' }));
    expect(alertSpy).toHaveBeenCalledWith('Log out?', expect.any(String), expect.any(Array));
    await pressAlertButton('Cancel');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('signedIn');
  });

  it('logout calls the API, then clears token, keychain and cache', async () => {
    await useAuthStore.getState().signIn(AUTH);
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/auth/logout') ? apiResponse(204) : apiResponse(200, ME),
    );
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Logout' }));
    await pressAlertButton('Log out');

    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test.example/api/v1/auth/logout');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
    expect(useAuthStore.getState().token).toBeNull();
    await expect(getToken()).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('logout still signs out locally when the API fails', async () => {
    await setToken('tok-1');
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Logout' }));
    await pressAlertButton('Log out');

    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    await expect(getToken()).resolves.toBeNull();
  });

  it('logout still signs out locally when the API answers 401', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
    );
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Logout' }));
    await pressAlertButton('Log out');
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
  });
});
