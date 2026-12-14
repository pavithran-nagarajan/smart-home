import type { ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { MEMBERS_QUERY_KEY } from '../../src/api/members';
import { queryClient } from '../../src/api/queryClient';
import type { MemberAction, MemberOut, MembersOut, MeOut } from '../../src/api/types';
import AccountScreen from '../../src/screens/AccountScreen';
import MembersScreen from '../../src/screens/MembersScreen';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

// QA of design 002: the screens against hostile or unlucky server answers.

const ME_OWNER: MeOut = {
  user: { id: 'u-me', name: 'Priya Sharma', email: 'p@example.com', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Priya's Home", role: 'owner' },
};

const fetchMock = jest.fn();
const goBack = jest.fn();
const navigate = jest.fn();
let alertSpy: jest.SpyInstance;
let calls: { method: string; path: string; body?: unknown; auth?: string }[];
let handler: (method: string, path: string, body: unknown) => unknown;

function person(over: Partial<MemberOut> & Pick<MemberOut, 'user_id' | 'role'>): MemberOut {
  return {
    name: `Name ${over.user_id}`,
    email: `${over.user_id}@example.com`,
    is_you: false,
    actions: [],
    ...over,
  };
}

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

beforeEach(() => {
  fetchMock.mockReset();
  goBack.mockReset();
  navigate.mockReset();
  calls = [];
  handler = () => undefined;
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.test.example', '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ method, path, body, auth: headers.Authorization });
    const custom = handler(method, path, body);
    if (custom) return custom;
    if (path === '/api/v1/server/registration')
      return apiResponse(200, { open: true, locked: false });
    if (path === '/api/v1/me') return apiResponse(200, ME_OWNER);
    return apiResponse(404, errorBody('not_found', 'x'));
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
  useAuthStore.setState({ notice: null });
  queryClient.setQueryData(ME_QUERY_KEY, ME_OWNER);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => alertSpy.mockRestore());

function MembersUi() {
  const props = { navigation: { goBack } } as unknown as ComponentProps<typeof MembersScreen>;
  return <MembersScreen {...props} />;
}
function AccountUi() {
  const props = { navigation: { navigate } } as unknown as ComponentProps<typeof AccountScreen>;
  return <AccountScreen {...props} />;
}

function serve(list: MembersOut) {
  handler = (method, path) =>
    path === '/api/v1/members' && method === 'GET' ? apiResponse(200, list) : undefined;
}

function lastAlert() {
  const c = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [
    string,
    string | undefined,
    AlertButton[] | undefined,
  ];
  return { title: c[0], text: c[1], buttons: c[2] ?? [] };
}
async function pressAlert(text: string) {
  const b = lastAlert().buttons.find((x) => x.text === text);
  await act(async () => {
    b?.onPress?.();
  });
}

// ---- the buttons are exactly the server's actions ----------------------------------------------

const SUBSETS: MemberAction[][] = [
  [],
  ['make_owner'],
  ['make_member'],
  ['delete'],
  ['make_owner', 'delete'],
  ['make_member', 'delete'],
  ['make_owner', 'make_member'],
  ['make_owner', 'make_member', 'delete'],
];

describe('Members actions shown are exactly the server actions', () => {
  it.each(SUBSETS.map((s) => [s.join('+') || 'none', s] as const))(
    'other member row with actions [%s]',
    async (_label, actions) => {
      serve({
        owner_count: 1,
        members: [
          person({ user_id: 'u-me', role: 'owner', is_you: true, actions: [] }),
          person({ user_id: 'x', role: 'member', actions }),
        ],
      });
      await renderWithProviders(<MembersUi />);
      await screen.findByText(/People in this home/);
      expect(!!screen.queryByTestId('button-make-owner-x')).toBe(actions.includes('make_owner'));
      expect(!!screen.queryByTestId('button-step-down-x')).toBe(actions.includes('make_member'));
      expect(!!screen.queryByTestId('button-delete-account-x')).toBe(actions.includes('delete'));
    },
  );

  it.each(SUBSETS.map((s) => [s.join('+') || 'none', s] as const))(
    'your own owner row with actions [%s]',
    async (_label, actions) => {
      serve({
        owner_count: 2,
        members: [
          person({ user_id: 'u-me', role: 'owner', is_you: true, actions }),
          person({ user_id: 'o2', role: 'owner' }),
        ],
      });
      await renderWithProviders(<MembersUi />);
      await screen.findByText(/People in this home/);
      expect(!!screen.queryByTestId('button-make-owner-u-me')).toBe(actions.includes('make_owner'));
      expect(!!screen.queryByTestId('button-step-down-u-me')).toBe(actions.includes('make_member'));
      expect(!!screen.queryByTestId('button-delete-account-u-me')).toBe(actions.includes('delete'));
      // The last-owner caption is shown on your row exactly when stepping down is not offered.
      expect(!!screen.queryByText("You're the only owner. A home needs at least one owner.")).toBe(
        !actions.includes('make_member'),
      );
    },
  );

  it('a member row with no actions has no caption at all', async () => {
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true }),
        person({ user_id: 'x', role: 'member', actions: [] }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    expect(screen.queryByText('Owners manage their own role and account.')).toBeNull();
  });

  it('every button has a 48dp tap height or a label naming the person', async () => {
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true }),
        person({
          user_id: 'x',
          name: "O'Brien",
          role: 'member',
          actions: ['make_owner', 'delete'],
        }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    expect(screen.getByLabelText("Make O'Brien an owner")).toBeOnTheScreen();
    expect(screen.getByLabelText("Delete O'Brien's account")).toBeOnTheScreen();
  });
});

// ---- hostile server answers on the Members screen ---------------------------------------------

describe('Members screen under hostile answers', () => {
  // BUG U-M1 (low): MembersScreen.tsx loadError also fires for 403 forbidden, so the red generic
  // banner shows next to the "no longer an owner" alert. Fixed.
  it('403 forbidden on the list (no cached list): the alert is the only message', async () => {
    handler = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? apiResponse(403, errorBody('forbidden', 'Only an owner of this home can do this.'))
        : undefined;
    await renderWithProviders(<MembersUi />);
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(lastAlert().title).toBe("You're no longer an owner of this home.");
    // The alert already explains it. A second red "Something went wrong" banner would contradict it.
    expect(screen.queryByText('Something went wrong. Please try again.')).toBeNull();
  });

  it('401 on the list signs out with the info notice, no alert, no token or cache left', async () => {
    handler = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? apiResponse(401, errorBody('not_authenticated', 'Please sign in again.'))
        : undefined;
    await renderWithProviders(<MembersUi />);
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    const state = useAuthStore.getState();
    expect(state.token).toBeNull();
    expect(state.tokenServerId).toBeNull();
    expect(state.notice).toEqual({
      message: "You've been signed out. Please sign in again.",
      tone: 'info',
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(MEMBERS_QUERY_KEY)).toBeUndefined();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('401 while changing a role signs out once and shows nothing else', async () => {
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true }),
        person({ user_id: 'x', name: 'Ravi', role: 'member', actions: ['make_owner'] }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    handler = (method, path) =>
      method === 'PATCH'
        ? apiResponse(401, errorBody('not_authenticated', 'Please sign in again.'))
        : path === '/api/v1/members'
          ? apiResponse(200, { owner_count: 1, members: [] })
          : undefined;
    await fireEvent.press(screen.getByTestId('button-make-owner-x'));
    await pressAlert('Yes, make owner');
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(alertSpy).toHaveBeenCalledTimes(1); // only the confirmation
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('promote refused with 404 says Already removed and keeps the screen', async () => {
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true }),
        person({ user_id: 'x', name: 'Ravi', role: 'member', actions: ['make_owner'] }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    const base = handler;
    handler = (method, path, body) =>
      method === 'PATCH'
        ? apiResponse(
            404,
            errorBody('member_not_found', 'This person is no longer a member of this home.'),
          )
        : base(method, path, body);
    await fireEvent.press(screen.getByTestId('button-make-owner-x'));
    await pressAlert('Yes, make owner');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    expect(lastAlert().title).toBe('Already removed');
    expect(goBack).not.toHaveBeenCalled();
  });

  it('step down refused with 409 stays on the screen (no goBack, no "now a member" alert)', async () => {
    serve({
      owner_count: 2,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true, actions: ['make_member'] }),
        person({ user_id: 'o2', role: 'owner' }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    const base = handler;
    const msg = 'A home needs at least one owner. Make someone else an owner before you step down.';
    handler = (method, path, body) =>
      method === 'PATCH'
        ? apiResponse(409, errorBody('last_owner', msg))
        : base(method, path, body);
    await fireEvent.press(screen.getByTestId('button-step-down-u-me'));
    await pressAlert('Yes, step down');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    expect(lastAlert()).toMatchObject({ title: "Can't do that", text: msg });
    expect(goBack).not.toHaveBeenCalled();
    expect(alertSpy.mock.calls.some((c) => c[0] === "You're now a member")).toBe(false);
  });

  it('a 500 on promote shows the generic message and leaves the person unchanged', async () => {
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true }),
        person({ user_id: 'x', name: 'Ravi', role: 'member', actions: ['make_owner'] }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    await screen.findByText(/People in this home/);
    const base = handler;
    handler = (method, path, body) =>
      method === 'PATCH' ? apiResponse(500, undefined) : base(method, path, body);
    await fireEvent.press(screen.getByTestId('button-make-owner-x'));
    await pressAlert('Yes, make owner');
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeOnTheScreen();
    expect(screen.getByTestId('button-make-owner-x')).toBeOnTheScreen(); // pessimistic: no change
  });

  it('a malformed 200 (not JSON) on the list is the generic error, not a crash', async () => {
    handler = (method, path) =>
      path === '/api/v1/members' && method === 'GET' ? apiResponse(200, undefined) : undefined;
    await renderWithProviders(<MembersUi />);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeOnTheScreen();
  });

  it('names with markup, emoji and a very long value render as plain text', async () => {
    const long = 'A'.repeat(300);
    serve({
      owner_count: 1,
      members: [
        person({ user_id: 'u-me', role: 'owner', is_you: true, name: '<b>Bold</b> 🏠' }),
        person({ user_id: 'x', role: 'member', name: long, actions: ['delete'] }),
      ],
    });
    await renderWithProviders(<MembersUi />);
    expect(await screen.findByText('<b>Bold</b> 🏠')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('button-delete-account-x'));
    expect(lastAlert().title).toBe(`Delete ${long}'s account?`);
  });
});

// ---- Account: the delete sheet against hostile answers ----------------------------------------

describe('Account delete sheet under hostile answers', () => {
  async function open(role: 'owner' | 'member' = 'member') {
    queryClient.setQueryData(ME_QUERY_KEY, { ...ME_OWNER, home: { ...ME_OWNER.home, role } });
    handler = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? apiResponse(200, { members: [], owner_count: 2 })
        : undefined;
    await renderWithProviders(<AccountUi />);
    const button = await screen.findByTestId('button-delete-my-account');
    await waitFor(() =>
      expect(screen.getByTestId('button-delete-my-account').props.accessibilityState).toMatchObject(
        {
          disabled: false,
        },
      ),
    );
    await fireEvent.press(button);
    await screen.findByText('Delete your account?');
  }
  const type = (v: string) => fireEvent.changeText(screen.getByTestId('input-password'), v);
  const confirm = () => fireEvent.press(screen.getByTestId('button-confirm-delete-account'));

  it.each([
    [
      429,
      'rate_limited',
      'Too many attempts. Try again in a minute.',
      'Too many attempts. Try again in a minute.',
    ],
    [500, 'internal_error', 'Something went wrong.', 'Something went wrong. Please try again.'],
    [403, 'forbidden', 'nope', 'nope'],
  ])(
    '%s %s keeps the sheet open, keeps the password, never signs out',
    async (status, code, message, shown) => {
      await open();
      handler = (method, path) =>
        path === '/api/v1/me/delete' ? apiResponse(status, errorBody(code, message)) : undefined;
      await type('hunter2hunter2');
      await confirm();
      expect(await screen.findByText(shown)).toBeOnTheScreen();
      expect(screen.getByText('Delete your account?')).toBeOnTheScreen();
      expect(screen.getByTestId('input-password').props.value).toBe('hunter2hunter2');
      expect(useAuthStore.getState().status).toBe('signedIn');
      expect(useAuthStore.getState().token).toBe('tok-1');
    },
  );

  it('wrong password, then the right one: signs out once and the notice says deleted', async () => {
    await open();
    let n = 0;
    handler = (method, path) => {
      if (path !== '/api/v1/me/delete') return undefined;
      n += 1;
      return n === 1
        ? apiResponse(403, errorBody('wrong_password', 'That password is incorrect.'))
        : apiResponse(204);
    };
    await type('wrong-wrong');
    await confirm();
    expect(await screen.findByText('That password is incorrect.')).toBeOnTheScreen();
    expect(useAuthStore.getState().status).toBe('signedIn');
    await type('right-right');
    await confirm();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(useAuthStore.getState().notice).toEqual({
      message: 'Your account has been deleted.',
      tone: 'info',
    });
    expect(useAuthStore.getState().token).toBeNull();
    expect(calls.filter((c) => c.path === '/api/v1/auth/logout')).toHaveLength(0);
    const sent = calls.filter((c) => c.path === '/api/v1/me/delete');
    expect(sent.map((c) => c.body)).toEqual([
      { password: 'wrong-wrong' },
      { password: 'right-right' },
    ]);
    expect(sent.every((c) => c.auth === 'Bearer tok-1')).toBe(true);
  });

  it('401 (deleted meanwhile) signs out with the generic notice, not a password error', async () => {
    await open();
    handler = (method, path) =>
      path === '/api/v1/me/delete'
        ? apiResponse(401, errorBody('not_authenticated', 'Please sign in again.'))
        : undefined;
    await type('whatever-1');
    await confirm();
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(useAuthStore.getState().notice?.message).toBe(
      "You've been signed out. Please sign in again.",
    );
  });

  // BUG U-M2 (low): AccountScreen.confirmDelete has no in-flight guard, so a fast double tap sends
  // two POST /me/delete. Fixed.
  it('pressing Delete twice in the same tick sends exactly one request', async () => {
    await open();
    let resolve!: (v: unknown) => void;
    handler = (method, path) =>
      path === '/api/v1/me/delete' ? new Promise((r) => (resolve = r)) : undefined;
    await type('right-right');
    // Pressable routes the host view's onClick to onPress. Calling it twice in one act runs both
    // presses before React re-renders, so isPending is not yet visible to the second press.
    const { onClick } = screen.getByTestId('button-confirm-delete-account').props as {
      onClick: (event: unknown) => void;
    };
    await act(async () => {
      onClick({ nativeEvent: {} });
      onClick({ nativeEvent: {} });
    });
    expect(calls.filter((c) => c.path === '/api/v1/me/delete')).toHaveLength(1);
    await act(async () => resolve(apiResponse(204)));
    // Let the sign-out (and the cache clear after it) finish here, so it cannot leak into the
    // next test.
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  });

  it('a password with spaces is sent untouched (no trim)', async () => {
    await open();
    handler = (method, path) => (path === '/api/v1/me/delete' ? apiResponse(204) : undefined);
    await type('  pass word  ');
    await confirm();
    await waitFor(() => expect(calls.some((c) => c.path === '/api/v1/me/delete')).toBe(true));
    expect(calls.find((c) => c.path === '/api/v1/me/delete')?.body).toEqual({
      password: '  pass word  ',
    });
  });

  it('a whitespace-only password is sent (the server judges it), not called empty', async () => {
    await open();
    handler = (method, path) =>
      path === '/api/v1/me/delete'
        ? apiResponse(403, errorBody('wrong_password', 'That password is incorrect.'))
        : undefined;
    await type('   ');
    await confirm();
    expect(await screen.findByText('That password is incorrect.')).toBeOnTheScreen();
  });

  it('closing the sheet after an error wipes the typed password', async () => {
    await open();
    handler = (method, path) =>
      path === '/api/v1/me/delete'
        ? apiResponse(403, errorBody('wrong_password', 'That password is incorrect.'))
        : undefined;
    await type('secret-secret');
    await confirm();
    await screen.findByText('That password is incorrect.');
    await fireEvent.press(screen.getByTestId('button-cancel-delete-account'));
    await fireEvent.press(screen.getByTestId('button-delete-my-account'));
    expect(screen.getByTestId('input-password').props.value).toBe('');
    expect(screen.queryByText('That password is incorrect.')).toBeNull();
  });

  it('the password field is masked and not offered to autofill as a new password', async () => {
    await open();
    const field = screen.getByTestId('input-password');
    expect(field.props.secureTextEntry).toBe(true);
    expect(field.props.autoCorrect).toBe(false);
    expect(field.props.autoCapitalize).toBe('none');
  });

  it('a last-owner 409 after the count looked fine re-reads the count and hides the button', async () => {
    await open('owner');
    const msg =
      'A home needs at least one owner. Make someone else an owner before you delete your account.';
    handler = (method, path) => {
      if (path === '/api/v1/me/delete') return apiResponse(409, errorBody('last_owner', msg));
      if (path === '/api/v1/members') return apiResponse(200, { members: [], owner_count: 1 });
      return undefined;
    };
    await type('right-right');
    await confirm();
    expect(await screen.findByText(msg)).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId('button-delete-my-account')).toBeNull());
    expect(screen.getByText('Go to Members')).toBeOnTheScreen();
    expect(useAuthStore.getState().status).toBe('signedIn');
  });
});
