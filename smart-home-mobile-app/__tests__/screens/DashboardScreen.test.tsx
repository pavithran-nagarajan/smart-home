import type { ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, Dimensions, type AlertButton } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut, MeOut } from '../../src/api/types';
import DashboardScreen from '../../src/screens/DashboardScreen';
import { getToken, setToken } from '../../src/auth/tokenStorage';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import {
  apiResponse,
  renderWithProviders,
  seedActiveServer,
  seedSignedIn,
  TEST_SERVER_ID,
} from '../testUtils';

const ME: MeOut = {
  user: {
    id: 'u1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: null,
    created_at: '2026-12-12T10:00:00Z',
  },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: ME.user,
  home: ME.home,
};

const fetchMock = jest.fn();
const GREETING_ASHA = /^Good (morning|afternoon|evening), Asha$/;

/** Like the real navigator: the Dashboard is unmounted as soon as the user is signed out. */
const navigate = jest.fn();
type Listener = () => void;
const listeners: Record<string, Listener[]> = {};
const addListener = jest.fn((event: string, callback: Listener) => {
  (listeners[event] ??= []).push(callback);
  return () => {
    listeners[event] = (listeners[event] ?? []).filter((l) => l !== callback);
  };
});
/** Fire a navigation event ('focus' or 'blur') the way the real navigator would. */
function emit(event: 'focus' | 'blur') {
  return act(async () => {
    (listeners[event] ?? []).forEach((l) => l());
  });
}
function Harness() {
  const status = useAuthStore((state) => state.status);
  const props = { navigation: { navigate, addListener } } as unknown as ComponentProps<
    typeof DashboardScreen
  >;
  return status === 'signedIn' ? <DashboardScreen {...props} /> : null;
}
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  navigate.mockReset();
  addListener.mockClear();
  for (const key of Object.keys(listeners)) delete listeners[key];
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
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

describe('DashboardScreen server line and Switch server', () => {
  it('shows the connected server below the home name', async () => {
    seedSignedIn();
    useServerStore.setState({
      servers: [
        {
          id: TEST_SERVER_ID,
          baseUrl: 'http://192.168.1.20:8000',
          homeName: null,
          addedAt: 'x',
          lastUsedAt: 'x',
        },
      ],
    });
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Connected · http://192.168.1.20:8000')).toBeOnTheScreen();
    expect(screen.getByLabelText('Connected to server http://192.168.1.20:8000')).toBeOnTheScreen();
  });

  it('drops https:// in the server line', async () => {
    seedSignedIn();
    useServerStore.setState({
      servers: [
        {
          id: TEST_SERVER_ID,
          baseUrl: 'https://home.example.com',
          homeName: null,
          addedAt: 'x',
          lastUsedAt: 'x',
        },
      ],
    });
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Connected · home.example.com')).toBeOnTheScreen();
  });

  it('falls back to the cached home name when /me has none', async () => {
    seedActiveServer('http://10.0.0.5', TEST_SERVER_ID, 'Cached Home');
    useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID });
    queryClient.setQueryData(ME_QUERY_KEY, { ...ME, home: { ...ME.home, name: null } });
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Cached Home')).toBeOnTheScreen();
  });

  it('shows no home name when both are null', async () => {
    seedActiveServer('http://10.0.0.5', TEST_SERVER_ID, null);
    useAuthStore.setState({ status: 'signedIn', token: 't', tokenServerId: TEST_SERVER_ID });
    queryClient.setQueryData(ME_QUERY_KEY, { ...ME, home: { ...ME.home, name: null } });
    await renderWithProviders(<Harness />);
    expect(screen.getByLabelText(GREETING_ASHA)).toBeOnTheScreen();
    expect(screen.queryByText("Asha's Home")).toBeNull();
    expect(screen.queryByText('Cached Home')).toBeNull();
    expect(screen.getByText('Your home server')).toBeOnTheScreen();
  });

  it('Switch server opens the SwitchServer page', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByTestId('button-switch-server'));
    expect(navigate).toHaveBeenCalledWith('SwitchServer');
  });
});

describe('DashboardScreen', () => {
  it('shows the greeting, home name and three Soon rows from seeded data', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByLabelText(GREETING_ASHA)).toBeOnTheScreen();
    expect(screen.getByText("Asha's Home")).toBeOnTheScreen();
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.getByText('Door sensors')).toBeOnTheScreen();
    expect(screen.getByText('Recent alerts')).toBeOnTheScreen();
    expect(screen.getAllByText('Soon')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Logout' })).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled(); // fresh seeded data, no refetch
  });

  it('shows a skeleton while loading, then the data', async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderWithProviders(<Harness />);
    expect(screen.getByLabelText('Loading your home')).toBeOnTheScreen();
    expect(screen.queryByLabelText(GREETING_ASHA)).toBeNull();
    expect(screen.getAllByText('Soon')).toHaveLength(3);

    await act(async () => resolve(apiResponse(200, ME)));
    expect(await screen.findByLabelText(GREETING_ASHA)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading your home')).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test.example/api/v1/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
  });

  it('shows an offline banner with Retry, still renders the cards, and recovers', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    expect(screen.getAllByText('Soon')).toHaveLength(3);
    expect(useAuthStore.getState().status).toBe('signedIn');

    fetchMock.mockResolvedValueOnce(apiResponse(200, ME));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText(GREETING_ASHA)).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();
  });

  it('keeps showing cached data if a refetch fails', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByLabelText(GREETING_ASHA)).toBeOnTheScreen();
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
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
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
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('logout still signs out locally when the API fails', async () => {
    await setToken(TEST_SERVER_ID, 'tok-1');
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByRole('button', { name: 'Logout' }));
    await pressAlertButton('Log out');

    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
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

const MEMBER_ME: MeOut = { ...ME, home: { ...ME.home, role: 'member' } };

describe('DashboardScreen "Your home" cards', () => {
  it('shows Members and Account cards to an owner', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Your home')).toBeOnTheScreen();
    const members = screen.getByTestId('card-members');
    expect(members).toBeOnTheScreen();
    expect(members.props.accessibilityLabel).toBe('Members');
    expect(members.props.accessibilityHint).toBe('Opens the list of people in this home');
    expect(screen.getByText('Manage people and registration')).toBeOnTheScreen();
    expect(screen.getByTestId('card-account').props.accessibilityLabel).toBe('Account');
    expect(screen.getByText('Your details and account')).toBeOnTheScreen();
  });

  it('shows only the Account card to a member', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    await renderWithProviders(<Harness />);
    expect(screen.queryByTestId('card-members')).toBeNull();
    expect(screen.getByTestId('card-account')).toBeOnTheScreen();
  });

  it('shows neither card while /me is loading', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(<Harness />);
    expect(screen.queryByTestId('card-members')).toBeNull();
    expect(screen.queryByTestId('card-account')).toBeNull();
    expect(screen.queryByText('Your home')).toBeNull();
  });

  it('shows only the Account card when /me failed and there is no data', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    expect(await screen.findByTestId('card-account')).toBeOnTheScreen();
    expect(screen.queryByTestId('card-members')).toBeNull();
  });

  it('opens Members and Account', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    await fireEvent.press(screen.getByTestId('card-members'));
    expect(navigate).toHaveBeenCalledWith('Members');
    await fireEvent.press(screen.getByTestId('card-account'));
    expect(navigate).toHaveBeenCalledWith('Account');
  });

  it('a role change in /me shows or hides the Members card', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    await renderWithProviders(<Harness />);
    expect(screen.queryByTestId('card-members')).toBeNull();
    await act(async () => queryClient.setQueryData(ME_QUERY_KEY, ME));
    expect(await screen.findByTestId('card-members')).toBeOnTheScreen();
    await act(async () => queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME));
    await waitFor(() => expect(screen.queryByTestId('card-members')).toBeNull());
  });
});

describe('DashboardScreen refresh', () => {
  it('pull-to-refresh refetches /me', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    fetchMock.mockResolvedValue(apiResponse(200, MEMBER_ME));
    await renderWithProviders(<Harness />);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      screen.getByTestId('dashboard-scroll').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('card-members')).toBeNull());
  });

  it('refetches /me when the screen regains focus, but not on the first focus', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    fetchMock.mockResolvedValue(apiResponse(200, ME));
    await renderWithProviders(<Harness />);
    await emit('focus'); // the initial focus
    expect(fetchMock).not.toHaveBeenCalled();
    await emit('blur'); // user opened Members
    await emit('focus'); // and came back
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await emit('focus'); // a second focus with no blur in between
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops listening when unmounted', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    const { unmount } = await renderWithProviders(<Harness />);
    await unmount();
    expect(listeners.focus ?? []).toHaveLength(0);
    expect(listeners.blur ?? []).toHaveLength(0);
  });
});

describe('DashboardScreen Home layout (design 003, 7.2)', () => {
  // Only the clock is faked: waitFor and the query client keep using the real timers.
  const REAL_TIMERS = [
    'nextTick',
    'setImmediate',
    'clearImmediate',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
    'performance',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'cancelIdleCallback',
    'hrtime',
  ] as const;
  afterEach(() => jest.useRealTimers());

  function at(hour: number) {
    jest.useFakeTimers({ now: new Date(2026, 11, 15, hour, 0, 0), doNotFake: [...REAL_TIMERS] });
  }

  it.each([
    [4, 'Good evening'],
    [5, 'Good morning'],
    [12, 'Good afternoon'],
    [17, 'Good evening'],
  ])('at %i:00 the header reads "%s, Asha"', async (hour, greeting) => {
    at(hour);
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    const header = screen.getByRole('header', { name: `${greeting}, Asha` });
    expect(header).toBeOnTheScreen();
    expect(screen.getByText(`${greeting},`)).toBeOnTheScreen();
    expect(screen.getByText('Asha')).toBeOnTheScreen();
  });

  it('shows only the greeting, without a comma, when /me failed with no data', async () => {
    at(20);
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    expect(await screen.findByRole('header', { name: 'Good evening' })).toBeOnTheScreen();
    expect(screen.queryByText('Good evening,')).toBeNull();
  });

  it('shows the greeting line with a skeleton while /me is loading', async () => {
    at(9);
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(<Harness />);
    const loading = screen.getByLabelText('Loading your home');
    expect(loading.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByText('Good morning,')).toBeOnTheScreen();
  });

  it('the logout icon button keeps its label and testID', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    const button = screen.getByRole('button', { name: 'Logout' });
    expect(button.props.testID).toBe('button-logout');
  });

  it('shows the neutral status banner and never claims the home is secure', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    const banner = screen.getByTestId('status-banner');
    expect(banner.props.accessibilityLabel).toBe(
      'No devices yet. Add cameras and sensors to monitor your home.',
    );
    expect(screen.queryByText('Home is secure')).toBeNull();
  });

  it('shows three static Soon rows with their labels', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByText('Security')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Cameras, Live view and recordings, coming soon'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Door sensors, Open and close status, coming soon'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Recent alerts, Activity from your devices, coming soon'),
    ).toBeOnTheScreen();
    expect(screen.getAllByRole('button').map((b) => b.props.testID)).not.toContain(undefined);
  });

  const withFontScale = (fontScale: number) =>
    Dimensions.set({ window: { ...Dimensions.get('window'), fontScale } });
  afterEach(() => act(async () => withFontScale(2))); // the Jest default

  it('the nav cards share a row for an owner at normal font size', async () => {
    withFontScale(1.3);
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    const row = screen.getByTestId('card-members').parent;
    expect(row).toHaveStyle({ flexDirection: 'row' });
    expect(screen.getByTestId('card-account').parent).toBe(row);
  });

  it('the nav cards stack above a font scale of 1.3', async () => {
    withFontScale(1.31);
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByTestId('card-members').parent).toHaveStyle({ flexDirection: 'column' });
  });

  it('a member has a single, full-width Account card', async () => {
    withFontScale(1);
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    await renderWithProviders(<Harness />);
    expect(screen.getByTestId('card-account')).toHaveStyle({ flex: 1 });
    expect(screen.queryByTestId('card-members')).toBeNull();
  });
});

describe('DashboardScreen server card status (design 003, 7.2)', () => {
  const status = () => screen.getByTestId('server-card');

  it('is connected when /me succeeded', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(<Harness />);
    expect(status()).toHaveTextContent('Connected', { exact: false });
    expect(screen.getByText("Asha's Home")).toBeOnTheScreen();
  });

  it('is checking while /me is pending without data', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(<Harness />);
    expect(status()).toHaveTextContent('Checking', { exact: false });
    expect(screen.getByLabelText(/^Checking server /)).toBeOnTheScreen();
  });

  it('is offline when /me hits a network error, even with cached data', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME, { updatedAt: 0 });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    await act(async () => {
      screen.getByTestId('dashboard-scroll').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(status()).toHaveTextContent('Offline', { exact: false }));
    expect(screen.getByLabelText(/^Offline\. Can't reach server /)).toBeOnTheScreen();
    // The cached data is still shown and there is no banner (the banner is for "no data").
    expect(screen.getByLabelText(GREETING_ASHA)).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();
  });

  it('is offline with the banner when there is no data, and connected again after Retry', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderWithProviders(<Harness />);
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    expect(status()).toHaveTextContent('Offline', { exact: false });

    fetchMock.mockResolvedValueOnce(apiResponse(200, ME));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(status()).toHaveTextContent('Connected', { exact: false }));
  });

  it('is connected when the server answered with an error', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(500, { error: { code: 'server_error', message: 'Something went wrong.' } }),
    );
    await renderWithProviders(<Harness />);
    await waitFor(() => expect(screen.queryByLabelText('Loading your home')).toBeNull());
    expect(status()).toHaveTextContent('Connected', { exact: false });
  });
});

describe('DashboardScreen Security rows (design 003, 14.1)', () => {
  it.each(['security-cameras', 'security-door-sensors', 'security-recent-alerts'])(
    '%s has a vertically centred Soon pill',
    async (id) => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, ME);
      await renderWithProviders(<Harness />);
      expect(screen.getByTestId(id)).toBeOnTheScreen();
      expect(screen.getByTestId(`${id}-trailing`)).toHaveStyle({ alignSelf: 'center' });
    },
  );
});
