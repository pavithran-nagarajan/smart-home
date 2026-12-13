import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import RegisterScreen from '../../src/screens/RegisterScreen';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders, seedActiveServer } from '../testUtils';

const AUTH: AuthOut = {
  access_token: 'tok-new',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, created_at: 'x' },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

const fetchMock = jest.fn();
const Stack = createNativeStackNavigator();

function LoginStub() {
  return null;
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
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  seedActiveServer();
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

  it('shows a banner when registration is disabled (403)', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(
        403,
        errorBody('registration_disabled', 'Registration is turned off on this home server.'),
      ),
    );
    await renderRegister();
    await fill();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Registration is turned off on this home server.',
    );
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
