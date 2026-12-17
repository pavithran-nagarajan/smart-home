import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import LoginScreen from '../../src/screens/LoginScreen';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse, renderWithProviders, seedActiveServer } from '../testUtils';

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: null,
  user: { id: 'u1', name: 'Asha', email: 'asha@example.com', phone: null, created_at: 'x' },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

const fetchMock = jest.fn();
function RegisterStub() {
  return null;
}

function ChangeServerStub() {
  return <Text>ChangeServer stub</Text>;
}

const Stack = createNativeStackNavigator();

async function renderLogin() {
  return await renderWithProviders(
    <Stack.Navigator>
      <Stack.Screen name="Login" component={LoginScreen as never} />
      <Stack.Screen name="Register" component={RegisterStub} />
      <Stack.Screen name="ChangeServer" component={ChangeServerStub} />
    </Stack.Navigator>,
  );
}

async function fill(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText('Email'), email);
  await fireEvent.changeText(screen.getByLabelText('Password'), password);
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
  seedActiveServer();
  useAppLockStore.setState({ pendingOffer: false });
});

describe('LoginScreen notices', () => {
  it('shows an info notice with the calm tone', async () => {
    useAuthStore.setState({
      notice: { message: 'Your account has been deleted.', tone: 'info' },
    });
    await renderLogin();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Your account has been deleted.');
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
  });

  it('shows an error notice (E9, E11) with the error tone', async () => {
    useAuthStore.setState({ notice: { message: 'You can save up to 20 servers.', tone: 'error' } });
    await renderLogin();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('You can save up to 20 servers.');
    expect(alert.props.accessibilityLiveRegion).toBe('assertive');
  });

  it('clears the notice when the user submits', async () => {
    useAuthStore.setState({ notice: { message: "You've been signed out.", tone: 'info' } });
    fetchMock.mockResolvedValue(apiResponse(200, AUTH));
    await renderLogin();
    await fill('asha@example.com', 'pw-pw-pw-1');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(useAuthStore.getState().notice).toBeNull());
  });

  it('a form error replaces the notice', async () => {
    useAuthStore.setState({ notice: { message: "You've been signed out.", tone: 'info' } });
    fetchMock.mockResolvedValue(
      apiResponse(401, { error: { code: 'invalid_credentials', message: 'x' } }),
    );
    await renderLogin();
    await fill('asha@example.com', 'bad');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email or password is incorrect')).toBeOnTheScreen();
    expect(screen.queryByText("You've been signed out.")).toBeNull();
  });
});

describe('LoginScreen server line', () => {
  it('shows the active server without https:// and a Change server button', async () => {
    seedActiveServer('https://home.example.com');
    await renderLogin();
    expect(screen.getByText('Server: home.example.com')).toBeOnTheScreen();
    expect(screen.getByTestId('button-change-server')).toBeOnTheScreen();
  });

  it('keeps http:// visible', async () => {
    seedActiveServer('http://localhost:8000');
    await renderLogin();
    expect(screen.getByText('Server: http://localhost:8000')).toBeOnTheScreen();
  });

  it('Change server navigates to ChangeServer', async () => {
    let resolve!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderLogin();
    await fireEvent.press(screen.getByTestId('button-change-server'));
    expect(await screen.findByText('ChangeServer stub')).toBeOnTheScreen();
    resolve(apiResponse(401, { error: { code: 'invalid_credentials', message: 'x' } }));
  });
});

describe('LoginScreen change server while signing in', () => {
  it('disables Change server during sign-in', async () => {
    let resolve!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderLogin();
    await fireEvent.changeText(screen.getByLabelText('Email'), 'asha@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByTestId('button-change-server')).toBeDisabled();
    await act(async () =>
      resolve(apiResponse(401, { error: { code: 'invalid_credentials', message: 'x' } })),
    );
  });
});

describe('LoginScreen', () => {
  it('validates email format and empty password without calling the API', async () => {
    await renderLogin();
    await fill('nope', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeOnTheScreen();
    expect(screen.getByText('Enter your password.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in on success and passes the trimmed email', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, AUTH));
    await renderLogin();
    await fill(' asha@example.com ', 'secret-pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
    expect(useAuthStore.getState().token).toBe('tok-1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test.example/api/v1/auth/login');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'asha@example.com',
      password: 'secret-pw',
    });
  });

  it('requests the fingerprint offer after a successful sign-in', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, AUTH));
    await renderLogin();
    await fill('asha@example.com', 'secret-pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(useAppLockStore.getState().pendingOffer).toBe(true));
  });

  it('requests no offer when the sign-in failed or was dropped', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(401, { error: { code: 'invalid_credentials', message: 'x' } }),
    );
    await renderLogin();
    await fill('asha@example.com', 'wrong-pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');
    expect(useAppLockStore.getState().pendingOffer).toBe(false);

    // The server changed while the request ran: signIn drops the token, so no offer either.
    fetchMock.mockImplementation(async () => {
      useServerStore.setState({ activeServerId: null });
      return apiResponse(200, AUTH);
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
  });

  it('shows a loading state and disables the form while submitting', async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderLogin();
    await fill('asha@example.com', 'secret-pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Sign in' }).props.accessibilityState,
      ).toMatchObject({ busy: true, disabled: true }),
    );
    expect(screen.getByLabelText('Email').props.editable).toBe(false);
    expect(screen.getByLabelText('Password').props.editable).toBe(false);

    await act(async () => resolve(apiResponse(200, AUTH)));
  });

  it('shows the generic message on 401 and nothing more specific', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(401, {
        error: { code: 'invalid_credentials', message: 'Email or password is incorrect' },
      }),
    );
    await renderLogin();
    await fill('asha@example.com', 'wrong-pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
    expect(useAuthStore.getState().status).toBe('signedOut');
    // The form is usable again.
    expect(screen.getByLabelText('Email').props.editable).toBe(true);
  });

  it('shows the server message on 429', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        429,
        { error: { code: 'rate_limited', message: 'Too many attempts. Try again in a minute.' } },
        { 'Retry-After': '60' },
      ),
    );
    await renderLogin();
    await fill('asha@example.com', 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Too many attempts. Try again in a minute.')).toBeOnTheScreen();
  });

  it('shows the network message when the server is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderLogin();
    await fill('asha@example.com', 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
  });

  it('maps a 422 field error onto the field', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(422, {
        error: {
          code: 'validation_error',
          message: 'Some fields are invalid.',
          fields: { email: 'Enter a valid email address.' },
        },
      }),
    );
    await renderLogin();
    await fill('a@b.co', 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeOnTheScreen();
  });

  it('shows a generic message on a server error', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(500, { error: { code: 'internal_error', message: 'Something went wrong.' } }),
    );
    await renderLogin();
    await fill('asha@example.com', 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeOnTheScreen();
  });

  it('clears the banner on the next attempt', async () => {
    fetchMock
      .mockResolvedValueOnce(
        apiResponse(401, { error: { code: 'invalid_credentials', message: 'x' } }),
      )
      .mockResolvedValueOnce(apiResponse(200, AUTH));
    await renderLogin();
    await fill('asha@example.com', 'bad');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Email or password is incorrect');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
  });

  it('opens Register from the Create an account link', async () => {
    await renderLogin();
    await fireEvent.press(screen.getByRole('button', { name: 'Create an account' }));
    await waitFor(() => expect(screen.queryByLabelText('Email')).toBeNull());
  });

  it('masks the password and offers a show toggle', async () => {
    await renderLogin();
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByLabelText('Show Password'));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
  });
});
