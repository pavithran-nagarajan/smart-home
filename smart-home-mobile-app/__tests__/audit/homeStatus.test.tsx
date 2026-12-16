import type { ComponentProps } from 'react';
import { act, screen, waitFor } from '@testing-library/react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import DashboardScreen from '../../src/screens/DashboardScreen';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

// Home status and banner (design 003, 7.2, section 9): "Offline" only from a NetworkError, a server
// answer (even an error) is "Connected", and the banner never claims the home is secure.
const ME: MeOut = {
  user: { id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};
const MEMBER: MeOut = { ...ME, home: { ...ME.home, role: 'member' } };

const fetchMock = jest.fn();
type Listener = () => void;
const listeners: Record<string, Listener[]> = {};
const navigation = {
  navigate: jest.fn(),
  addListener: (event: string, cb: Listener) => {
    (listeners[event] ??= []).push(cb);
    return () => {
      listeners[event] = (listeners[event] ?? []).filter((l) => l !== cb);
    };
  },
};
const emit = (event: 'focus' | 'blur') =>
  act(async () => {
    (listeners[event] ?? []).forEach((l) => l());
  });
const home = () => (
  <DashboardScreen {...({ navigation } as unknown as ComponentProps<typeof DashboardScreen>)} />
);

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  for (const k of Object.keys(listeners)) delete listeners[k];
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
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
});

afterEach(() => jest.useRealTimers());

const serverLine = () => screen.getByTestId('server-card');

describe('server card status', () => {
  it('a network failure shows Offline in the card and the banner, with no data', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderWithProviders(home());
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    expect(
      screen.getByLabelText("Offline. Can't reach server http://192.168.1.20:8000"),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Connected to server/)).toBeNull();
  });

  it.each([500, 502, 503, 504])(
    'a %s answer from the server counts as Connected (the server answered), with the generic banner',
    async (status) => {
      fetchMock.mockResolvedValue(
        apiResponse(status, { error: { code: 'server_error', message: 'x' } }),
      );
      await renderWithProviders(home());
      await waitFor(() =>
        expect(
          screen.getByLabelText('Connected to server http://192.168.1.20:8000'),
        ).toBeOnTheScreen(),
      );
      expect(screen.queryByLabelText(/^Offline/)).toBeNull();
      expect(screen.queryByText("Can't reach your home server")).toBeNull();
      expect(screen.getByText('Retry')).toBeOnTheScreen();
      // The header drops the comma and the name when /me failed.
      expect(screen.getByLabelText(/^Good (morning|afternoon|evening)$/)).toBeOnTheScreen();
    },
  );

  it('cached data plus a failed refresh by network shows Offline, then Connected after a good refetch', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderWithProviders(home());
    expect(screen.getByLabelText('Connected to server http://192.168.1.20:8000')).toBeOnTheScreen();

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ME_QUERY_KEY });
    });
    expect(
      await screen.findByLabelText("Offline. Can't reach server http://192.168.1.20:8000"),
    ).toBeOnTheScreen();
    // Cached data stays on screen, with no error banner (the banner needs "no data").
    expect(screen.getByLabelText(/^Good (morning|afternoon|evening), Asha$/)).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();

    fetchMock.mockResolvedValueOnce(apiResponse(200, ME));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ME_QUERY_KEY });
    });
    expect(
      await screen.findByLabelText('Connected to server http://192.168.1.20:8000'),
    ).toBeOnTheScreen();
  });

  it('shows Checking while the first /me request is pending', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await renderWithProviders(home());
    expect(screen.getByLabelText('Checking server http://192.168.1.20:8000')).toBeOnTheScreen();
    expect(serverLine()).toBeOnTheScreen();
  });
});

describe('the neutral status banner never claims the home is secure', () => {
  const FORBIDDEN = /secure|no new alerts|all clear|safe/i;

  const scenarios: [string, () => void][] = [
    ['owner with data', () => queryClient.setQueryData(ME_QUERY_KEY, ME)],
    ['member with data', () => queryClient.setQueryData(ME_QUERY_KEY, MEMBER)],
    ['loading', () => fetchMock.mockReturnValue(new Promise(() => undefined))],
    ['network error', () => fetchMock.mockRejectedValue(new TypeError('Network request failed'))],
    [
      'server error',
      () => fetchMock.mockResolvedValue(apiResponse(500, { error: { code: 'x', message: 'x' } })),
    ],
  ];

  it.each(scenarios)('%s', async (_name, setup) => {
    setup();
    await renderWithProviders(home());
    const banner = await screen.findByTestId('status-banner');
    expect(banner.props.accessibilityLabel).toBe(
      'No devices yet. Add cameras and sensors to monitor your home.',
    );
    expect(screen.getByText('No devices yet')).toBeOnTheScreen();
    expect(screen.getByText('Add cameras and sensors to monitor your home.')).toBeOnTheScreen();
    expect(screen.queryByText(FORBIDDEN)).toBeNull();
    expect(screen.queryByLabelText(FORBIDDEN)).toBeNull();
  });

  it('is announced as a summary, not an alert, so it does not interrupt a screen reader', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    await renderWithProviders(home());
    expect(screen.getByTestId('status-banner').props.accessibilityRole).toBe('summary');
  });
});

describe('greeting freshness', () => {
  // Design 7.2: the greeting is "computed on every render, so it updates on refocus and refresh".
  // On refocus the screen only invalidates /me; with unchanged data (and an already cached home
  // name) nothing re-renders, so the greeting used to stay stale (fixed: focus re-renders).
  it('shows the new greeting when the screen is focused again after the clock passed noon', async () => {
    jest.useFakeTimers({
      now: new Date(2026, 11, 16, 11, 59),
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
      ],
    });
    // The home name is already cached on the saved server: otherwise the refetch's
    // setHomeName(null -> name) changes the server store and re-renders the screen by accident,
    // which hides the bug (that is why an earlier version of this test appeared "fixed").
    useServerStore.setState((s) => ({
      servers: s.servers.map((x) => ({ ...x, homeName: ME.home.name })),
    }));
    queryClient.setQueryData(ME_QUERY_KEY, ME);
    fetchMock.mockImplementation(async () => apiResponse(200, ME));
    await renderWithProviders(home());
    expect(screen.getByLabelText('Good morning, Asha')).toBeOnTheScreen();

    await emit('blur');
    jest.setSystemTime(new Date(2026, 11, 16, 12, 5));
    await emit('focus');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByLabelText('Good afternoon, Asha')).toBeOnTheScreen();
  });
});
