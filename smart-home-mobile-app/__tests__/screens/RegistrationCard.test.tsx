import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut, RegistrationOut } from '../../src/api/types';
import RegistrationCard from '../../src/components/RegistrationCard';
import { apiResponse, renderWithProviders, seedSignedIn } from '../testUtils';

const ME: MeOut = {
  user: { id: 'u1', name: 'Priya', email: 'priya@example.com', phone: null, created_at: 'x' },
  home: { server_id: 's', name: 'Home', role: 'owner' },
};

const ON_TEXT =
  'On. Anyone who can reach this server can create an account. New accounts join your home as members.';
const OFF_TEXT =
  'Off. Nobody can create a new account. People who already have one can still sign in.';
const LOCKED_TEXT =
  'Off. Locked by the server setting REGISTRATION_ENABLED=false. Change that setting on the server to use this switch.';

const fetchMock = jest.fn();
let state: RegistrationOut;
let putResponse: (body: { open: boolean }) => unknown;
let puts: { open: boolean }[];
let announceSpy: jest.SpyInstance;

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

beforeEach(() => {
  fetchMock.mockReset();
  state = { open: true, locked: false };
  puts = [];
  putResponse = (body) => {
    state = { ...state, open: body.open };
    return apiResponse(200, state);
  };
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    if (!url.endsWith('/api/v1/server/registration')) return apiResponse(404, errorBody('x', 'x'));
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body as string) as { open: boolean };
      puts.push(body);
      return putResponse(body);
    }
    return apiResponse(200, state);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
  queryClient.setQueryData(ME_QUERY_KEY, ME);
  announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
});

afterEach(() => announceSpy.mockRestore());

const getSwitch = () => screen.getByTestId('switch-registration');

describe('RegistrationCard texts and accessibility', () => {
  it('shows the heading, the label and the On text with a checked switch', async () => {
    await renderWithProviders(<RegistrationCard />);
    expect(await screen.findByText(ON_TEXT)).toBeOnTheScreen();
    expect(screen.getByText('Registration')).toBeOnTheScreen();
    expect(screen.getByText('Allow new accounts')).toBeOnTheScreen();
    const sw = getSwitch();
    expect(sw.props.accessibilityLabel).toBe('Allow new accounts');
    expect(sw.props.accessibilityRole).toBe('switch');
    expect(sw.props.accessibilityState).toMatchObject({ checked: true, disabled: false });
  });

  it('shows the Off text with an unchecked switch', async () => {
    state = { open: false, locked: false };
    await renderWithProviders(<RegistrationCard />);
    expect(await screen.findByText(OFF_TEXT)).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: false });
  });

  it('shows the locked text with the switch off and disabled', async () => {
    state = { open: false, locked: true };
    await renderWithProviders(<RegistrationCard />);
    expect(await screen.findByText(LOCKED_TEXT)).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  });

  it('while loading the switch is disabled and the text says Checking registration…', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    await renderWithProviders(<RegistrationCard />);
    expect(screen.getByText('Checking registration…')).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a load error shows the message and Retry, which recovers', async () => {
    let fail = true;
    fetchMock.mockImplementation(async () =>
      fail ? Promise.reject(new TypeError('Network request failed')) : apiResponse(200, state),
    );
    await renderWithProviders(<RegistrationCard />);
    expect(await screen.findByText("Couldn't load the registration setting.")).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ disabled: true });
    fail = false;
    await fireEvent.press(screen.getByTestId('button-retry-registration'));
    expect(await screen.findByText(ON_TEXT)).toBeOnTheScreen();
  });
});

describe('RegistrationCard toggling', () => {
  it('turning it off shows the requested value as pending, then the result', async () => {
    let resolve!: (v: unknown) => void;
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    putResponse = (body) => {
      state = { ...state, open: body.open };
      return new Promise((r) => (resolve = () => r(apiResponse(200, state))));
    };
    await fireEvent(getSwitch(), 'valueChange', false);
    await waitFor(() =>
      expect(getSwitch().props.accessibilityState).toMatchObject({
        checked: false,
        disabled: true,
      }),
    );
    expect(screen.getByText(ON_TEXT)).toBeOnTheScreen(); // description follows the saved state
    await act(async () => resolve(undefined));
    expect(await screen.findByText(OFF_TEXT)).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: false });
    expect(puts).toEqual([{ open: false }]);
    expect(announceSpy).toHaveBeenCalledWith('Registration turned off');
  });

  it('turning it on announces Registration turned on', async () => {
    state = { open: false, locked: false };
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(OFF_TEXT);
    await fireEvent(getSwitch(), 'valueChange', true);
    expect(await screen.findByText(ON_TEXT)).toBeOnTheScreen();
    expect(puts).toEqual([{ open: true }]);
    expect(announceSpy).toHaveBeenCalledWith('Registration turned on');
  });

  it('a failure moves the switch back and shows the message in the card', async () => {
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    putResponse = () =>
      apiResponse(429, errorBody('rate_limited', 'Too many attempts. Try again in a minute.'));
    await fireEvent(getSwitch(), 'valueChange', false);
    expect(await screen.findByText('Too many attempts. Try again in a minute.')).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(screen.getByText(ON_TEXT)).toBeOnTheScreen();
  });

  it('a network failure moves the switch back with the offline message', async () => {
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    putResponse = () => Promise.reject(new TypeError('Network request failed'));
    await fireEvent(getSwitch(), 'valueChange', false);
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: true });
  });

  it('409 registration_locked shows the server message and refetches the setting', async () => {
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    const message =
      'Registration is locked off by the server setting REGISTRATION_ENABLED=false. Change it on the server to use this switch.';
    putResponse = () => {
      state = { open: false, locked: true }; // the server's lock is what the refetch will show
      return apiResponse(409, errorBody('registration_locked', message));
    };
    await fireEvent(getSwitch(), 'valueChange', false);
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(await screen.findByText(LOCKED_TEXT)).toBeOnTheScreen();
    expect(getSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  });

  it('a 403 forbidden refetches /me (the caller may have lost ownership)', async () => {
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    putResponse = () =>
      apiResponse(403, errorBody('forbidden', 'Only an owner of this home can do this.'));
    await fireEvent(getSwitch(), 'valueChange', false);
    expect(await screen.findByText('Only an owner of this home can do this.')).toBeOnTheScreen();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ME_QUERY_KEY });
    invalidate.mockRestore();
  });

  it('clears an old error when the owner tries again', async () => {
    await renderWithProviders(<RegistrationCard />);
    await screen.findByText(ON_TEXT);
    putResponse = () => apiResponse(500, errorBody('internal_error', 'x'));
    await fireEvent(getSwitch(), 'valueChange', false);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeOnTheScreen();
    putResponse = (body) => {
      state = { ...state, open: body.open };
      return apiResponse(200, state);
    };
    await fireEvent(getSwitch(), 'valueChange', false);
    await waitFor(() =>
      expect(screen.queryByText('Something went wrong. Please try again.')).toBeNull(),
    );
  });
});
