import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { AccessibilityInfo } from 'react-native';

import { MEMBERS_QUERY_KEY } from '../../src/api/members';
import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import EditDetailsScreen from '../../src/screens/EditDetailsScreen';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

const ME: MeOut = {
  user: {
    id: 'u-me',
    name: 'Priya Sharma',
    email: 'priya@example.com',
    phone: '+919876543210',
    created_at: 'x',
  },
  home: { server_id: TEST_SERVER_ID, name: "Priya's Home", role: 'owner' },
};

const goBack = jest.fn();
const fetchMock = jest.fn();
const Stack = createNativeStackNavigator();
let patchResponse: () => unknown;
let patches: unknown[];

function Screen() {
  const props = { navigation: { goBack } } as unknown as ComponentProps<typeof EditDetailsScreen>;
  return <EditDetailsScreen {...props} />;
}

async function renderEdit(me: MeOut = ME) {
  queryClient.setQueryData(ME_QUERY_KEY, me);
  return await renderWithProviders(
    <Stack.Navigator>
      <Stack.Screen name="Edit" component={Screen} />
    </Stack.Navigator>,
  );
}

const errorBody = (code: string, message: string, fields?: Record<string, string>) => ({
  error: { code, message, ...(fields ? { fields } : {}) },
});

beforeEach(() => {
  goBack.mockReset();
  patches = [];
  patchResponse = () => apiResponse(200, ME);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/v1/me') && init?.method === 'PATCH') {
      patches.push(JSON.parse(init.body as string));
      return patchResponse();
    }
    return apiResponse(404, errorBody('not_found', 'x'));
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
  useAuthStore.setState({ notice: null });
});

afterAll(() => {
  queryClient.clear();
});

const type = (id: string, value: string) => fireEvent.changeText(screen.getByTestId(id), value);
const save = () => fireEvent.press(screen.getByTestId('button-save-changes'));

describe('EditDetailsScreen prefill', () => {
  it('shows the stored name, email and the phone split into country and digits', async () => {
    await renderEdit();
    expect(screen.getByTestId('screen-edit-details')).toBeOnTheScreen();
    expect(screen.getByTestId('input-name').props.value).toBe('Priya Sharma');
    expect(screen.getByTestId('input-email').props.value).toBe('priya@example.com');
    expect(screen.getByTestId('input-phone-optional').props.value).toBe('9876543210');
    expect(screen.getByText('India (+91)')).toBeOnTheScreen();
    expect(
      screen.getByText('10 digits, without +91. Leave blank to remove your number.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('input-current-password')).toBeNull();
  });

  it('prefills a Singapore number', async () => {
    await renderEdit({ ...ME, user: { ...ME.user, phone: '+6581234567' } });
    expect(screen.getByTestId('input-phone-optional').props.value).toBe('81234567');
    expect(screen.getByText('Singapore (+65)')).toBeOnTheScreen();
  });

  it('with no phone the field is empty and the country is India', async () => {
    await renderEdit({ ...ME, user: { ...ME.user, phone: null } });
    expect(screen.getByTestId('input-phone-optional').props.value).toBe('');
    expect(screen.getByText('India (+91)')).toBeOnTheScreen();
    expect(screen.queryByTestId('unrecognised-phone-notice')).toBeNull();
  });

  it('an unrecognised stored phone shows the notice and a blank field; saving sends nothing for it', async () => {
    await renderEdit({ ...ME, user: { ...ME.user, phone: '+44123' } });
    expect(
      screen.getByText(
        "Your saved number +44123 can't be shown here. Enter it again, or leave the field blank to keep it.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('input-phone-optional').props.value).toBe('');
    await type('input-name', 'New Name');
    await save();
    await waitFor(() => expect(patches).toEqual([{ name: 'New Name' }]));
  });
});

describe('EditDetailsScreen current password', () => {
  it('appears only while the email differs, and is cleared when the email goes back', async () => {
    await renderEdit();
    await type('input-email', 'new@example.com');
    const field = await screen.findByTestId('input-current-password');
    expect(field.props.secureTextEntry).toBe(true);
    expect(
      screen.getByText('You sign in with your email, so changing it needs your password.'),
    ).toBeOnTheScreen();
    await type('input-current-password', 'secret-pass');
    await type('input-email', 'priya@example.com');
    expect(screen.queryByTestId('input-current-password')).toBeNull();
    await type('input-email', 'new@example.com');
    expect((await screen.findByTestId('input-current-password')).props.value).toBe('');
  });

  it('a change of case only is not an email change', async () => {
    await renderEdit();
    await type('input-email', 'PRIYA@example.com');
    expect(screen.queryByTestId('input-current-password')).toBeNull();
    await save();
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(patches).toEqual([]);
  });

  it('is required when the email changed, with the exact message, and nothing is sent', async () => {
    await renderEdit();
    await type('input-email', 'new@example.com');
    await save();
    expect(
      await screen.findByText('Enter your current password to change your email.'),
    ).toBeOnTheScreen();
    expect(patches).toEqual([]);
  });
});

describe('EditDetailsScreen submit', () => {
  it('sends only the changed fields: name only', async () => {
    await renderEdit();
    await type('input-name', '  Asha Rao ');
    await save();
    await waitFor(() => expect(patches).toEqual([{ name: 'Asha Rao' }]));
  });

  it('sends email with current_password and normalises the email', async () => {
    await renderEdit();
    await type('input-email', ' New@Example.com ');
    await type('input-current-password', 'secret-pass');
    await save();
    await waitFor(() =>
      expect(patches).toEqual([{ email: 'new@example.com', current_password: 'secret-pass' }]),
    );
  });

  it('sends a changed phone as E.164, and null when the field is cleared', async () => {
    await renderEdit();
    await type('input-phone-optional', '9123456789');
    await save();
    await waitFor(() => expect(patches).toEqual([{ phone: '+919123456789' }]));
    patches.length = 0;
    await type('input-phone-optional', '');
    await save();
    await waitFor(() => expect(patches).toEqual([{ phone: null }]));
  });

  it('an unchanged form makes no request and goes back', async () => {
    await renderEdit();
    await save();
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(patches).toEqual([]);
  });

  it('client validation: blank name, bad phone length; nothing is sent', async () => {
    await renderEdit();
    await type('input-name', '   ');
    await type('input-phone-optional', '123');
    await save();
    expect(await screen.findByText('Enter your name.')).toBeOnTheScreen();
    expect(screen.getByText('Enter a 10-digit phone number for India.')).toBeOnTheScreen();
    expect(patches).toEqual([]);
  });

  it('success updates me, invalidates members, announces and goes back', async () => {
    const updated: MeOut = { ...ME, user: { ...ME.user, name: 'Asha Rao' } };
    patchResponse = () => apiResponse(200, updated);
    queryClient.setQueryData(MEMBERS_QUERY_KEY, { members: [], owner_count: 1 });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
    await renderEdit();
    await type('input-name', 'Asha Rao');
    await save();
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual(updated);
    expect(queryClient.getQueryState(MEMBERS_QUERY_KEY)?.isInvalidated).toBe(true);
    expect(announce).toHaveBeenCalledWith('Your details are saved.');
    announce.mockRestore();
  });

  it('the form is disabled while sending, and a double tap sends once', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      patches.push(JSON.parse(init?.body as string));
      await gate;
      return apiResponse(200, ME);
    });
    await renderEdit();
    await type('input-name', 'Asha Rao');
    const button = screen.getByTestId('button-save-changes');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(screen.getByTestId('input-name').props.editable).toBe(false));
    await act(async () => release());
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(patches).toHaveLength(1);
  });
});

describe('EditDetailsScreen errors', () => {
  const submitEmailChange = async () => {
    await renderEdit();
    await type('input-email', 'new@example.com');
    await type('input-current-password', 'secret-pass');
    await save();
  };

  it('409 email_taken shows under Email', async () => {
    patchResponse = () =>
      apiResponse(409, errorBody('email_taken', 'An account with this email already exists.'));
    await submitEmailChange();
    expect(await screen.findByText('An account with this email already exists.')).toBeOnTheScreen();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('403 wrong_password shows under Current password and keeps the typed password', async () => {
    patchResponse = () =>
      apiResponse(403, errorBody('wrong_password', 'That password is incorrect.'));
    await submitEmailChange();
    expect(await screen.findByText('That password is incorrect.')).toBeOnTheScreen();
    expect(screen.getByTestId('input-current-password').props.value).toBe('secret-pass');
    expect(goBack).not.toHaveBeenCalled();
  });

  it('422 fields map to their inputs; unknown keys go to the banner', async () => {
    patchResponse = () =>
      apiResponse(
        422,
        errorBody('validation_error', 'Some fields are invalid.', {
          name: 'Name must be at most 100 characters.',
          phone: 'Use digits only, without the country code.',
          extra: 'Something else is wrong.',
        }),
      );
    await renderEdit();
    await type('input-name', 'Asha');
    await save();
    expect(await screen.findByText('Name must be at most 100 characters.')).toBeOnTheScreen();
    expect(screen.getByText('Use digits only, without the country code.')).toBeOnTheScreen();
    expect(screen.getByText('Something else is wrong.')).toBeOnTheScreen();
  });

  it('422 on current_password and email map to their inputs', async () => {
    patchResponse = () =>
      apiResponse(
        422,
        errorBody('validation_error', 'Some fields are invalid.', {
          email: 'Your email must not be the same as your password.',
          current_password: 'Enter your current password to change your email.',
        }),
      );
    await submitEmailChange();
    expect(
      await screen.findByText('Your email must not be the same as your password.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Enter your current password to change your email.')).toBeOnTheScreen();
  });

  it.each([
    [
      '429',
      () =>
        apiResponse(429, errorBody('rate_limited', 'Too many attempts. Try again in a minute.')),
      'Too many attempts. Try again in a minute.',
    ],
    [
      '500',
      () => apiResponse(500, errorBody('internal_error', 'x')),
      'Something went wrong. Please try again.',
    ],
  ])('%s shows a banner above the button', async (_name, response, message) => {
    patchResponse = response;
    await renderEdit();
    await type('input-name', 'Asha');
    await save();
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('a network error shows the offline banner', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderEdit();
    await type('input-name', 'Asha');
    await save();
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
  });

  it('401 signs out through the global handler and shows no field error', async () => {
    patchResponse = () => apiResponse(401, errorBody('not_authenticated', 'Please sign in again.'));
    await renderEdit();
    await type('input-name', 'Asha');
    await save();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(useAuthStore.getState().notice?.message).toBe(
      "You've been signed out. Please sign in again.",
    );
  });
});
