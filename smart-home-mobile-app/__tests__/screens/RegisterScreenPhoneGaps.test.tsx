import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import RegisterScreen from '../../src/screens/RegisterScreen';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders, seedActiveServer } from '../testUtils';

// Extra phone cases found while testing T21-T24 (tester): gaps the developer's tests do not cover.

const AUTH: AuthOut = {
  access_token: 'tok-new',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, created_at: 'x' },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

const fetchMock = jest.fn();
const Stack = createNativeStackNavigator();
const PHONE = 'Phone (optional)';

async function renderRegister() {
  return await renderWithProviders(
    <Stack.Navigator initialRouteName="Register">
      <Stack.Screen name="Register" component={RegisterScreen as never} />
    </Stack.Navigator>,
  );
}

async function fillBase() {
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Asha Rao');
  await fireEvent.changeText(screen.getByLabelText('Email'), 'asha@example.com');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'correct horse');
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), 'correct horse');
}

async function chooseCountry(name: string) {
  await fireEvent.press(screen.getByRole('button', { name: /^Country code,/ }));
  await fireEvent.press(screen.getByRole('radio', { name }));
}

async function submit() {
  await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
}

function sentBody() {
  const init = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  seedActiveServer();
});

describe('RegisterScreen phone: extra cases', () => {
  it('sends no phone when Singapore is picked, a number typed, then cleared', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await fillBase();
    await chooseCountry('Singapore +65');
    await fireEvent.changeText(screen.getByLabelText(PHONE), '81234567');
    await fireEvent.changeText(screen.getByLabelText(PHONE), '');
    await submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect('phone' in sentBody()).toBe(false);
  });

  it('trims spaces around the number before joining it to the dial code', async () => {
    fetchMock.mockResolvedValue(apiResponse(201, AUTH));
    await renderRegister();
    await fillBase();
    await fireEvent.changeText(screen.getByLabelText(PHONE), '  9876543210  ');
    await submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentBody().phone).toBe('+919876543210');
  });

  it('rejects a number pasted with the dial code and does not submit', async () => {
    await renderRegister();
    await fillBase();
    await fireEvent.changeText(screen.getByLabelText(PHONE), '+919876543210');
    await submit();
    expect(await screen.findByText('Use digits only, without the country code.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects Arabic-Indic digits on the client', async () => {
    await renderRegister();
    await fillBase();
    await fireEvent.changeText(screen.getByLabelText(PHONE), '٩٨٧٦٥٤٣٢١٠');
    await submit();
    expect(await screen.findByText('Use digits only, without the country code.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-checks straight away after a failed submit, even if the field was never blurred', async () => {
    await renderRegister();
    await fillBase();
    await fireEvent.changeText(screen.getByLabelText(PHONE), '81234567');
    await chooseCountry('India +91'); // already India; keeps it
    await submit();
    expect(await screen.findByText('Enter a 10-digit phone number for India.')).toBeOnTheScreen();
    await chooseCountry('Singapore +65');
    await waitFor(() =>
      expect(screen.queryByText('Enter a 10-digit phone number for India.')).toBeNull(),
    );
  });

  it('shows a server phone error under the phone field, then submits again once fixed', async () => {
    fetchMock.mockResolvedValueOnce(
      apiResponse(422, {
        error: {
          code: 'validation_error',
          message: 'Some fields are invalid.',
          fields: { phone: 'Choose India (+91) or Singapore (+65).' },
        },
      }),
    );
    fetchMock.mockResolvedValueOnce(apiResponse(201, AUTH));
    await renderRegister();
    await fillBase();
    await fireEvent.changeText(screen.getByLabelText(PHONE), '9876543210');
    await submit();
    expect(await screen.findByText('Choose India (+91) or Singapore (+65).')).toBeOnTheScreen();
    expect(screen.queryByRole('alert', { name: /Some fields/ })).toBeNull();
    await submit();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('disables the country dropdown while submitting', async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderRegister();
    await fillBase();
    await submit();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^Country code,/ }).props.accessibilityState,
      ).toMatchObject({ disabled: true }),
    );
    resolve(apiResponse(201, AUTH));
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedIn'));
  });
});
