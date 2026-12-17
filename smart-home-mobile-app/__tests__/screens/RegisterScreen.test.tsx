import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import RegisterScreen from '../../src/screens/RegisterScreen';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, installFetch, renderWithProviders, seedActiveServer } from '../testUtils';

const AUTH: AuthOut = {
  access_token: 'tok-new',
  token_type: 'bearer',
  expires_at: null,
  user: { id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, created_at: 'x' },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

const fetchMock = jest.fn();
const Stack = createNativeStackNavigator();

function LoginStub() {
  return null;
}

function LoginMarker() {
  return <Text>LOGIN MARKER</Text>;
}

async function renderRegister() {
  return await renderWithProviders(
    <Stack.Navigator initialRouteName="Register">
      <Stack.Screen name="Login" component={LoginStub} />
      <Stack.Screen name="Register" component={RegisterScreen as never} />
    </Stack.Navigator>,
  );
}

async function fill(overrides: Partial<Record<string, string>> = {}) {
  const values = {
    Name: 'Asha Rao',
    Email: 'asha@example.com',
    'Phone (optional)': '',
    Password: 'correct horse',
    'Confirm password': 'correct horse',
    ...overrides,
  };
  for (const [label, value] of Object.entries(values)) {
    await fireEvent.changeText(screen.getByLabelText(label), value as string);
  }
}

async function chooseCountry(name: string) {
  await fireEvent.press(screen.getByRole('button', { name: /^Country code,/ }));
  await fireEvent.press(screen.getByRole('radio', { name }));
}

async function submit() {
  await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
}

function errorBody(code: string, message: string, fields?: Record<string, string>) {
  return { error: { code, message, ...(fields ? { fields } : {}) } };
}

beforeEach(() => {
  fetchMock.mockReset();
  installFetch(fetchMock);
  queryClient.clear();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  seedActiveServer();
  useAppLockStore.setState({ pendingOffer: false });
});

describe('RegisterScreen', () => {
  it('blocks a confirm-password mismatch on the client', async () => {
    await renderRegister();
    await fill({ 'Confirm password': 'something else' });
    await submit();
    expect(await screen.findByText('Passwords do not match')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validates required fields on the client', async () => {
    await renderRegister();
    await fill({ Name: '', Email: 'bad', Password: 'short' });
    await submit();
    expect(await screen.findByText('Enter your name.')).toBeOnTheScreen();
    expect(screen.getByText('Enter a valid email address.')).toBeOnTheScreen();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('defaults the country to India and the hint follows the country', async () => {
    await renderRegister();
    expect(screen.getByRole('button', { name: 'Country code, India +91' })).toBeOnTheScreen();
    expect(screen.getByText('10 digits, without +91')).toBeOnTheScreen();
    await chooseCountry('Singapore +65');
    expect(screen.getByRole('button', { name: 'Country code, Singapore +65' })).toBeOnTheScreen();
    expect(screen.getByText('8 digits, without +65')).toBeOnTheScreen();
    expect(screen.queryByText('10 digits, without +91')).toBeNull();
  });

  it('sets the phone input keyboard props', async () => {
    await renderRegister();
    const input = screen.getByLabelText('Phone (optional)');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.autoComplete).toBe('tel-national');
    expect(input.props.maxLength).toBe(15);
  });

  it('blocks a wrong-length number and shows the error under the phone field', async () => {
    await renderRegister();
    await fill({ 'Phone (optional)': '98765' });
    await submit();
    expect(await screen.findByText('Enter a 10-digit phone number for India.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Phone (optional)').props.accessibilityHint).toBe(
      'Enter a 10-digit phone number for India.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('blocks non-digits with the digits-only message', async () => {
    await renderRegister();
    await fill({ 'Phone (optional)': '98765 43210' });
    await submit();
    expect(await screen.findByText('Use digits only, without the country code.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-checks the number when the country changes, once the field is touched', async () => {
    await renderRegister();
    const input = screen.getByLabelText('Phone (optional)');
    await fireEvent.changeText(input, '81234567');
    await fireEvent(input, 'blur');
    expect(screen.queryByText('Enter a 10-digit phone number for India.')).toBeNull();
    await chooseCountry('Singapore +65');
    await chooseCountry('India +91');
    expect(await screen.findByText('Enter a 10-digit phone number for India.')).toBeOnTheScreen();
  });

  it('does not nag an untouched number when the country changes', async () => {
    await renderRegister();
    await fireEvent.changeText(screen.getByLabelText('Phone (optional)'), '81234567');
    await chooseCountry('Singapore +65');
    await chooseCountry('India +91');
    expect(screen.queryByText('Enter a 10-digit phone number for India.')).toBeNull();
  });

  it('ignores the country when the number is blank', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await chooseCountry('Singapore +65');
    await fill({ 'Phone (optional)': '   ' });
    await submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    expect('phone' in JSON.parse(init.body as string)).toBe(false);
  });

  it('registers, omits an empty phone and confirm password, and signs in', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await fill();
    await submit();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
    expect(useAuthStore.getState().token).toBe('tok-new');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test.example/api/v1/auth/register');
    expect(JSON.parse(init.body as string)).toEqual({
      name: 'Asha Rao',
      email: 'asha@example.com',
      password: 'correct horse',
    });
  });

  it('requests the fingerprint offer after registering, but not after a failure', async () => {
    fetchMock.mockResolvedValueOnce(
      apiResponse(409, errorBody('email_taken', 'An account with this email already exists.')),
    );
    await renderRegister();
    await fill();
    await submit();
    await screen.findByText('An account with this email already exists.');
    expect(useAppLockStore.getState().pendingOffer).toBe(false);

    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await submit();
    await waitFor(() => expect(useAppLockStore.getState().pendingOffer).toBe(true));
  });

  it('sends a valid Indian number as +91 and the digits', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await fill({ 'Phone (optional)': '9876543210' });
    await submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string).phone).toBe('+919876543210');
  });

  it('sends a valid Singapore number as +65 and the digits', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await chooseCountry('Singapore +65');
    await fill({ 'Phone (optional)': '81234567' });
    await submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string).phone).toBe('+6581234567');
  });

  it('shows a 409 under the Email field', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(409, errorBody('email_taken', 'An account with this email already exists.')),
    );
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByText('An account with this email already exists.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Email').props.accessibilityHint).toBe(
      'An account with this email already exists.',
    );
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('maps 422 fields onto their inputs', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        422,
        errorBody('validation_error', 'Some fields are invalid.', {
          email: 'Enter a valid email address.',
          phone: 'Enter a 10-digit phone number for India.',
          password: 'Password must not be the same as your email.',
        }),
      ),
    );
    await renderRegister();
    await fill();
    await submit();
    await waitFor(() =>
      expect(screen.getByLabelText('Email').props.accessibilityHint).toBe(
        'Enter a valid email address.',
      ),
    );
    expect(screen.getByLabelText('Phone (optional)').props.accessibilityHint).toBe(
      'Enter a 10-digit phone number for India.',
    );
    expect(screen.getByLabelText('Password').props.accessibilityHint).toBe(
      'Password must not be the same as your email.',
    );
  });

  it('shows unmapped 422 fields in the banner', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        422,
        errorBody('validation_error', 'Some fields are invalid.', { _: 'Bad body.' }),
      ),
    );
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Bad body.');
  });

  it('switches to the closed panel when registration is disabled (403), discarding the form', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        403,
        errorBody('registration_disabled', 'Registration is closed on this server.'),
      ),
    );
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByText('Registration is closed on this server')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
  });

  it('a 403 with another code still shows its message in a banner', async () => {
    fetchMock.mockResolvedValue(apiResponse(403, errorBody('forbidden', 'Not allowed.')));
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed.');
    expect(screen.getByLabelText('Name')).toBeOnTheScreen();
  });

  it('shows the network message when the server is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderRegister();
    await fill();
    await submit();
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
  });

  it('shows the server message on 429', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(429, errorBody('rate_limited', 'Too many attempts. Try again in a minute.'), {
        'Retry-After': '60',
      }),
    );
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByText('Too many attempts. Try again in a minute.')).toBeOnTheScreen();
  });

  it('disables the form while submitting', async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderRegister();
    await fill();
    await submit();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Create account' }).props.accessibilityState,
      ).toMatchObject({ busy: true }),
    );
    expect(screen.getByLabelText('Name').props.editable).toBe(false);
    resolve(apiResponse(201, AUTH));
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
  });
});

describe('RegisterScreen closed state', () => {
  const CLOSED_TEXT =
    'Ask an owner of this home to turn on registration in the app, then try again.';

  it('shows the closed panel instead of the form when the status says closed', async () => {
    installFetch(fetchMock, () => apiResponse(200, { open: false }));
    await renderRegister();
    expect(await screen.findByText('Registration is closed on this server')).toBeOnTheScreen();
    expect(screen.getByText(CLOSED_TEXT)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled(); // no registration attempt was made
  });

  it('shows the form when the status says open', async () => {
    await renderRegister();
    expect(screen.getByText('Create your account')).toBeOnTheScreen();
    await waitFor(() =>
      expect(screen.queryByText('Registration is closed on this server')).toBeNull(),
    );
  });

  it('shows the form while the status is loading', async () => {
    installFetch(fetchMock, () => new Promise(() => undefined));
    await renderRegister();
    expect(screen.getByLabelText('Name')).toBeOnTheScreen();
  });

  it.each([
    ['a network failure', () => Promise.reject(new TypeError('Network request failed'))],
    ['a 404 from an older server', () => apiResponse(404, errorBody('not_found', 'Not found.'))],
    ['a 429', () => apiResponse(429, errorBody('rate_limited', 'Too many attempts.'))],
  ])('shows the form after %s', async (_name, status) => {
    installFetch(fetchMock, status);
    await renderRegister();
    await waitFor(() => expect(globalThis.fetch).toBeDefined());
    await act(async () => undefined);
    expect(screen.getByLabelText('Name')).toBeOnTheScreen();
    expect(screen.queryByText('Registration is closed on this server')).toBeNull();
  });

  it('asks the public status endpoint without a token', async () => {
    useAuthStore.setState({ token: 'tok', tokenServerId: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10' });
    const spy = jest.fn(() => Promise.resolve(apiResponse(200, { open: true })));
    installFetch(fetchMock, spy);
    await renderRegister();
    await waitFor(() => expect(spy).toHaveBeenCalled());
  });

  it('Try again asks again, and shows the form once registration is on', async () => {
    let open = false;
    installFetch(fetchMock, () => apiResponse(200, { open }));
    await renderRegister();
    await screen.findByText('Registration is closed on this server');
    open = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Create your account')).toBeOnTheScreen();
  });

  it('Try again keeps the panel while it is still closed', async () => {
    const status = jest.fn(() => apiResponse(200, { open: false }));
    installFetch(fetchMock, status);
    await renderRegister();
    await screen.findByText('Registration is closed on this server');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Registration is closed on this server')).toBeOnTheScreen();
  });

  it('Back to sign in goes to Login', async () => {
    installFetch(fetchMock, () => apiResponse(200, { open: false }));
    await renderWithProviders(
      <Stack.Navigator initialRouteName="Register">
        <Stack.Screen name="Login" component={LoginMarker} />
        <Stack.Screen name="Register" component={RegisterScreen as never} />
      </Stack.Navigator>,
    );
    await screen.findByText('Registration is closed on this server');
    await fireEvent.press(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByText('LOGIN MARKER')).toBeOnTheScreen();
  });

  it('after a 403 on submit, Try again goes back to the form when the status is open', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        403,
        errorBody('registration_disabled', 'Registration is closed on this server.'),
      ),
    );
    await renderRegister();
    await fill();
    await submit();
    await screen.findByText('Registration is closed on this server');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Create your account')).toBeOnTheScreen();
    expect(screen.getByLabelText('Name').props.value).toBe(''); // typed values were discarded
  });
});
