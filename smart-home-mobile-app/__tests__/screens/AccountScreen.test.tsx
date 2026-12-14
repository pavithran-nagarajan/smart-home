import type { ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut, MembersOut } from '../../src/api/types';
import AccountScreen from '../../src/screens/AccountScreen';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

const OWNER: MeOut = {
  user: {
    id: 'u-me',
    name: 'Priya Sharma',
    email: 'priya@example.com',
    phone: '+919876543210',
    created_at: 'x',
  },
  home: { server_id: TEST_SERVER_ID, name: "Priya's Home", role: 'owner' },
};
const MEMBER: MeOut = {
  user: { ...OWNER.user, id: 'u-r', name: 'Ravi Kumar', email: 'ravi@example.com', phone: null },
  home: { ...OWNER.home, role: 'member' },
};

const fetchMock = jest.fn();
const navigate = jest.fn();
let membersResponse: () => unknown;
let deleteResponse: () => unknown;
let calls: { method: string; path: string; body?: unknown }[];

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

const ownersOut = (count: number): MembersOut => ({ members: [], owner_count: count });

function Screen() {
  const props = { navigation: { navigate } } as unknown as ComponentProps<typeof AccountScreen>;
  return <AccountScreen {...props} />;
}

beforeEach(() => {
  fetchMock.mockReset();
  navigate.mockReset();
  calls = [];
  membersResponse = () => apiResponse(200, ownersOut(2));
  deleteResponse = () => apiResponse(204);
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.test.example', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(init.body as string) : undefined });
    if (path === '/api/v1/members') return membersResponse();
    if (path === '/api/v1/me/delete') return deleteResponse();
    if (path === '/api/v1/auth/logout') return apiResponse(204);
    return apiResponse(404, errorBody('not_found', 'x'));
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
  useAuthStore.setState({ notice: null });
  queryClient.setQueryData(ME_QUERY_KEY, OWNER);
});

async function openSheet() {
  const button = await screen.findByTestId('button-delete-my-account');
  await waitFor(() =>
    expect(screen.getByTestId('button-delete-my-account').props.accessibilityState).toMatchObject({
      disabled: false,
    }),
  );
  await fireEvent.press(button);
  expect(await screen.findByText('Delete your account?')).toBeOnTheScreen();
}

const typeIn = (value: string) => fireEvent.changeText(screen.getByTestId('input-password'), value);
const confirm = () => fireEvent.press(screen.getByTestId('button-confirm-delete-account'));

describe('AccountScreen details', () => {
  it('shows name, email, phone, role, home and server', async () => {
    await renderWithProviders(<Screen />);
    expect(screen.getByLabelText('Name: Priya Sharma')).toBeOnTheScreen();
    expect(screen.getByLabelText('Email: priya@example.com')).toBeOnTheScreen();
    expect(screen.getByLabelText('Phone: +919876543210')).toBeOnTheScreen();
    expect(screen.getByLabelText('Role: Owner')).toBeOnTheScreen();
    expect(screen.getByLabelText("Home: Priya's Home")).toBeOnTheScreen();
    expect(screen.getByLabelText('Server: api.test.example')).toBeOnTheScreen();
  });

  it('shows "Not added" for a missing phone, Member for the role, and hides a null home', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, {
      ...MEMBER,
      home: { ...MEMBER.home, name: null },
    });
    await renderWithProviders(<Screen />);
    expect(screen.getByLabelText('Phone: Not added')).toBeOnTheScreen();
    expect(screen.getByLabelText('Role: Member')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Home:/)).toBeNull();
  });

  it('shows a skeleton while /me loads and an error with Retry if it fails', async () => {
    queryClient.clear();
    let fail = true;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fetchMock.mockImplementation(async (url: string) => {
      if (!url.endsWith('/api/v1/me')) return apiResponse(404, errorBody('x', 'x'));
      if (!fail) return apiResponse(200, MEMBER);
      await gate;
      throw new TypeError('Network request failed');
    });
    await renderWithProviders(<Screen />);
    expect(screen.getByLabelText('Loading your details')).toBeOnTheScreen();
    release();
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByLabelText('Name: Ravi Kumar')).toBeOnTheScreen();
  });
});

describe('AccountScreen delete section', () => {
  it('a member sees the explanation and the Delete my account button', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    expect(
      screen.getByText(
        "This deletes your account from this home server and signs you out on all your devices. This can't be undone.",
      ),
    ).toBeOnTheScreen();
    const button = screen.getByTestId('button-delete-my-account');
    expect(button.props.accessibilityState).toMatchObject({ disabled: false });
    expect(calls.some((c) => c.path === '/api/v1/members')).toBe(false); // members never ask
  });

  it('the last owner sees why they cannot delete, no button, and Go to Members', async () => {
    membersResponse = () => apiResponse(200, ownersOut(1));
    await renderWithProviders(<Screen />);
    expect(
      await screen.findByText(
        "You're the only owner of this home, so you can't delete your account yet. A home needs at least one owner. Make someone else an owner on the Members page first.",
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('button-delete-my-account')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Members' }));
    expect(navigate).toHaveBeenCalledWith('Members');
  });

  it('an owner with another owner sees the button', async () => {
    await renderWithProviders(<Screen />);
    const button = await screen.findByTestId('button-delete-my-account');
    await waitFor(() => expect(button.props.accessibilityState).toMatchObject({ disabled: false }));
    expect(screen.queryByText('Go to Members')).toBeNull();
  });

  it('an owner sees a disabled button while the owner count loads', async () => {
    membersResponse = () => new Promise(() => undefined);
    await renderWithProviders(<Screen />);
    expect(screen.getByTestId('button-delete-my-account').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it('an owner sees an enabled button if the owner count failed', async () => {
    membersResponse = () => apiResponse(500, errorBody('internal_error', 'x'));
    await renderWithProviders(<Screen />);
    await waitFor(() =>
      expect(screen.getByTestId('button-delete-my-account').props.accessibilityState).toMatchObject(
        {
          disabled: false,
        },
      ),
    );
  });
});

describe('AccountScreen delete sheet', () => {
  it('shows the title, text, password field and buttons', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    await openSheet();
    expect(
      screen.getByText(
        "Enter your password to confirm. You will be signed out on all your devices and can't sign in again with this account.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Password')).toBeOnTheScreen();
    expect(screen.getByTestId('button-confirm-delete-account')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeOnTheScreen();
  });

  it('an empty password shows "Enter your password." and sends nothing', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    await openSheet();
    await confirm();
    expect(await screen.findByText('Enter your password.')).toBeOnTheScreen();
    expect(calls.some((c) => c.path === '/api/v1/me/delete')).toBe(false);
  });

  it('403 wrong_password shows under the field; the sheet stays open with the typed password', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    deleteResponse = () =>
      apiResponse(403, errorBody('wrong_password', 'That password is incorrect.'));
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('not-my-password');
    await confirm();
    expect(await screen.findByText('That password is incorrect.')).toBeOnTheScreen();
    expect(screen.getByTestId('input-password').props.value).toBe('not-my-password');
    expect(useAuthStore.getState().status).toBe('signedIn');
  });

  it('409 last_owner shows a banner inside the sheet', async () => {
    deleteResponse = () =>
      apiResponse(
        409,
        errorBody(
          'last_owner',
          'A home needs at least one owner. Make someone else an owner before you delete your account.',
        ),
      );
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('right-password');
    await confirm();
    expect(
      await screen.findByText(
        'A home needs at least one owner. Make someone else an owner before you delete your account.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText('Delete your account?')).toBeOnTheScreen();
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
  ])('%s shows a banner in the sheet', async (_name, response, message) => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    deleteResponse = response;
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('pw');
    await confirm();
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.getByTestId('input-password').props.value).toBe('pw');
  });

  it('a network error shows the offline message in the sheet', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    deleteResponse = () => Promise.reject(new TypeError('Network request failed'));
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('pw');
    await confirm();
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
    expect(useAuthStore.getState().status).toBe('signedIn');
  });

  it('success signs out with the info notice, sends the password in the body and never calls logout', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('my-real-password');
    await confirm();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(useAuthStore.getState().notice).toEqual({
      message: 'Your account has been deleted.',
      tone: 'info',
    });
    expect(calls.find((c) => c.path === '/api/v1/me/delete')).toEqual({
      method: 'POST',
      path: '/api/v1/me/delete',
      body: { password: 'my-real-password' },
    });
    expect(calls.some((c) => c.path === '/api/v1/auth/logout')).toBe(false);
  });

  it('while sending the button shows busy and Cancel is disabled', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    deleteResponse = () => new Promise(() => undefined);
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('pw');
    await confirm();
    await waitFor(() =>
      expect(
        screen.getByTestId('button-confirm-delete-account').props.accessibilityState,
      ).toMatchObject({
        busy: true,
      }),
    );
    expect(screen.getByRole('button', { name: 'Cancel' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByTestId('input-password').props.editable).toBe(false);
  });

  it('Cancel closes the sheet and the password is gone when it opens again', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    await openSheet();
    await typeIn('secret');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete your account?')).toBeNull());
    await openSheet();
    expect(screen.getByTestId('input-password').props.value).toBe('');
    expect(calls.some((c) => c.path === '/api/v1/me/delete')).toBe(false);
  });

  it('the backdrop closes the sheet too', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    await renderWithProviders(<Screen />);
    await openSheet();
    await fireEvent.press(screen.getByTestId('sheet-backdrop', { includeHiddenElements: true }));
    await waitFor(() => expect(screen.queryByText('Delete your account?')).toBeNull());
  });
});

describe('AccountScreen refresh', () => {
  it('pull-to-refresh refetches /me', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER);
    fetchMock.mockImplementation(async (url: string) => {
      calls.push({ method: 'GET', path: url.replace('https://api.test.example', '') });
      return apiResponse(200, MEMBER);
    });
    await renderWithProviders(<Screen />);
    await act(async () => {
      screen.getByTestId('screen-account').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/v1/me')).toBe(true));
  });
});
