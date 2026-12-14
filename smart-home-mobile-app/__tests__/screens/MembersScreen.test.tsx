import type { ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MemberOut, MembersOut, MeOut } from '../../src/api/types';
import MembersScreen from '../../src/screens/MembersScreen';
import { apiResponse, renderWithProviders, seedSignedIn } from '../testUtils';

const ME: MeOut = {
  user: {
    id: 'u-me',
    name: 'Priya Sharma',
    email: 'priya@example.com',
    phone: null,
    created_at: 'x',
  },
  home: { server_id: 's', name: "Priya's Home", role: 'owner' },
};

const priya: MemberOut = {
  user_id: 'u-me',
  name: 'Priya Sharma',
  email: 'priya@example.com',
  role: 'owner',
  is_you: true,
  actions: [],
};
const ravi: MemberOut = {
  user_id: 'u-ravi',
  name: 'Ravi Kumar',
  email: 'ravi@example.com',
  role: 'member',
  is_you: false,
  actions: ['make_owner', 'delete'],
};
const sam: MemberOut = {
  user_id: 'u-sam',
  name: 'Sam Owner',
  email: 'sam@example.com',
  role: 'owner',
  is_you: false,
  actions: [],
};

const fetchMock = jest.fn();
const goBack = jest.fn();
let list: MembersOut;
let registration = { open: true, locked: false };
let calls: { method: string; path: string; body?: unknown }[];
let alertSpy: jest.SpyInstance;
let announceSpy: jest.SpyInstance;

type Handler = (method: string, path: string, body: unknown) => unknown;
let override: Handler | null;

function installServer() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.test.example', '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, path, body });
    const custom = override?.(method, path, body);
    if (custom) return custom;
    if (path === '/api/v1/members' && method === 'GET') return apiResponse(200, list);
    if (path === '/api/v1/server/registration' && method === 'GET')
      return apiResponse(200, registration);
    if (path === '/api/v1/me') return apiResponse(200, ME);
    if (method === 'PATCH') return apiResponse(200, { ...ravi, role: body.role });
    if (method === 'DELETE') return apiResponse(204);
    return apiResponse(404, { error: { code: 'not_found', message: 'x' } });
  });
}

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

function Screen() {
  const props = { navigation: { goBack } } as unknown as ComponentProps<typeof MembersScreen>;
  return <MembersScreen {...props} />;
}

async function renderScreen() {
  await renderWithProviders(<Screen />);
  await screen.findByText(/People in this home/);
}

function lastAlert() {
  const call = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [
    string,
    string | undefined,
    AlertButton[] | undefined,
  ];
  return { title: call[0], text: call[1], buttons: call[2] ?? [] };
}

async function pressAlert(text: string) {
  const button = lastAlert().buttons.find((b) => b.text === text);
  await act(async () => {
    button?.onPress?.();
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  goBack.mockReset();
  calls = [];
  override = null;
  registration = { open: true, locked: false };
  list = { members: [priya, ravi], owner_count: 1 };
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn('tok-1');
  queryClient.setQueryData(ME_QUERY_KEY, ME);
  installServer();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
});

afterEach(() => {
  alertSpy.mockRestore();
  announceSpy.mockRestore();
});

describe('MembersScreen list', () => {
  it('shows a loading skeleton, then the people', async () => {
    let resolve!: (v: unknown) => void;
    override = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? new Promise((r) => (resolve = r))
        : undefined;
    await renderWithProviders(<Screen />);
    const skeleton = await screen.findByLabelText('Loading members');
    expect(skeleton.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.queryByText(/People in this home/)).toBeNull();
    await act(async () => resolve(apiResponse(200, list)));
    expect(await screen.findByText('People in this home (2)')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading members')).toBeNull();
  });

  it('shows names, emails, the You pill and the role badges', async () => {
    await renderScreen();
    expect(screen.getByText('Priya Sharma')).toBeOnTheScreen();
    expect(screen.getByText('priya@example.com')).toBeOnTheScreen();
    expect(screen.getByText('Ravi Kumar')).toBeOnTheScreen();
    expect(screen.getByText('You')).toBeOnTheScreen();
    expect(screen.getAllByText('You')).toHaveLength(1);
    expect(screen.getByTestId('member-role-u-me')).toHaveTextContent('Owner');
    expect(screen.getByTestId('member-role-u-ravi')).toHaveTextContent('Member');
    expect(screen.getByTestId('member-u-me')).toBeOnTheScreen();
  });

  it('the name line has one full accessibility label', async () => {
    await renderScreen();
    expect(screen.getByLabelText('Priya Sharma, Owner, you')).toBeOnTheScreen();
    expect(screen.getByLabelText('Ravi Kumar, Member')).toBeOnTheScreen();
  });

  it('offers only the actions the server listed, each as its own labelled button', async () => {
    await renderScreen();
    expect(screen.getByTestId('button-make-owner-u-ravi')).toBeOnTheScreen();
    expect(screen.getByLabelText('Make Ravi Kumar an owner')).toBeOnTheScreen();
    expect(screen.getByLabelText("Delete Ravi Kumar's account")).toBeOnTheScreen();
    expect(screen.getByTestId('button-delete-account-u-ravi')).toBeOnTheScreen();
    expect(screen.queryByTestId('button-step-down-u-me')).toBeNull();
    expect(screen.queryByTestId('button-delete-account-u-me')).toBeNull();
    expect(screen.queryByTestId('button-make-owner-u-me')).toBeNull();
  });

  it('shows the last-owner caption on your own row and no step-down button', async () => {
    await renderScreen();
    expect(
      screen.getByText("You're the only owner. A home needs at least one owner."),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Step down to member')).toBeNull();
  });

  it('with another owner: Step down on your row (no caption), caption on theirs', async () => {
    list = {
      members: [
        { ...priya, actions: ['make_member'] },
        { ...sam, actions: [] },
      ],
      owner_count: 2,
    };
    await renderScreen();
    expect(screen.getByTestId('button-step-down-u-me')).toBeOnTheScreen();
    expect(screen.getByLabelText('Step down to member')).toBeOnTheScreen();
    expect(screen.queryByText(/only owner/)).toBeNull();
    expect(screen.getByText('Owners manage their own role and account.')).toBeOnTheScreen();
    expect(screen.queryByTestId('button-delete-account-u-sam')).toBeNull();
  });

  it('shows the hint when you are the only person', async () => {
    list = { members: [priya], owner_count: 1 };
    await renderScreen();
    expect(
      screen.getByText(
        'Only you so far. When registration is on, people who create an account on this server join your home as members.',
      ),
    ).toBeOnTheScreen();
    await act(async () => undefined);
  });

  it('does not show the hint when others are in the home', async () => {
    await renderScreen();
    expect(screen.queryByText(/Only you so far/)).toBeNull();
  });
});

describe('MembersScreen load errors', () => {
  it('network failure without data: banner with Retry, which recovers', async () => {
    let fail = true;
    override = (method, path) =>
      path === '/api/v1/members' && method === 'GET' && fail
        ? Promise.reject(new TypeError('Network request failed'))
        : undefined;
    await renderWithProviders(<Screen />);
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('People in this home (2)')).toBeOnTheScreen();
    expect(screen.queryByText("Can't reach your home server")).toBeNull();
  });

  it('a server error without data shows the generic message', async () => {
    override = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? apiResponse(500, errorBody('internal_error', 'x'))
        : undefined;
    await renderWithProviders(<Screen />);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeOnTheScreen();
  });

  it('keeps the list and shows the banner above it when a refresh fails', async () => {
    await renderScreen();
    override = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? Promise.reject(new TypeError('Network request failed'))
        : undefined;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['members'] });
    });
    expect(await screen.findByText("Can't reach your home server")).toBeOnTheScreen();
    expect(screen.getByText('Ravi Kumar')).toBeOnTheScreen();
  });

  it('a 403 forbidden on the list explains and goes back', async () => {
    override = (method, path) =>
      path === '/api/v1/members' && method === 'GET'
        ? apiResponse(403, errorBody('forbidden', 'Only an owner of this home can do this.'))
        : undefined;
    await renderWithProviders(<Screen />);
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    expect(lastAlert().title).toBe("You're no longer an owner of this home.");
    await pressAlert('OK');
    expect(goBack).toHaveBeenCalledTimes(1);
  });
});

describe('MembersScreen confirmations', () => {
  it('Make owner asks first, with the exact text, and Cancel does nothing', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-make-owner-u-ravi'));
    expect(lastAlert().title).toBe('Make Ravi Kumar an owner?');
    expect(lastAlert().text).toBe(
      'Ravi Kumar will be able to manage members and registration, and make other people owners. Only Ravi Kumar can undo this, by stepping down.',
    );
    expect(lastAlert().buttons.map((b) => b.text)).toEqual(['Cancel', 'Yes, make owner']);
    await pressAlert('Cancel');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('Step down asks first, with the exact text, and Cancel does nothing', async () => {
    list = { members: [{ ...priya, actions: ['make_member'] }, sam], owner_count: 2 };
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-step-down-u-me'));
    expect(lastAlert().title).toBe('Step down to member?');
    expect(lastAlert().text).toBe(
      'You will no longer be able to manage members or registration. Another owner can make you an owner again.',
    );
    expect(lastAlert().buttons.map((b) => b.text)).toEqual(['Cancel', 'Yes, step down']);
    await pressAlert('Cancel');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('Delete asks first and adds the new-account warning while registration is on', async () => {
    await renderScreen();
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/api/v1/server/registration')).toBe(true),
    );
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    expect(lastAlert().title).toBe("Delete Ravi Kumar's account?");
    expect(lastAlert().text).toBe(
      "Ravi Kumar will be signed out on all their devices and can't sign in again. This can't be undone. While registration is on, they could create a new account.",
    );
    const buttons = lastAlert().buttons;
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Yes, delete']);
    expect(buttons[1]?.style).toBe('destructive');
    await pressAlert('Cancel');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('Delete leaves out the new-account warning when registration is off', async () => {
    registration = { open: false, locked: false };
    await renderScreen();
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/api/v1/server/registration')).toBe(true),
    );
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    expect(lastAlert().text).toBe(
      "Ravi Kumar will be signed out on all their devices and can't sign in again. This can't be undone.",
    );
  });
});

describe('MembersScreen actions', () => {
  it('promote: PATCH owner, announces, refreshes the list', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-make-owner-u-ravi'));
    list = {
      members: [
        { ...priya, actions: ['make_member'] },
        { ...ravi, role: 'owner', actions: [] },
      ],
      owner_count: 2,
    };
    await pressAlert('Yes, make owner');
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch).toEqual({
      method: 'PATCH',
      path: '/api/v1/members/u-ravi',
      body: { role: 'owner' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('member-role-u-ravi')).toHaveTextContent('Owner'),
    );
    expect(announceSpy).toHaveBeenCalledWith('Ravi Kumar is now an owner.');
    expect(screen.queryByTestId('button-make-owner-u-ravi')).toBeNull();
    expect(screen.getByTestId('button-step-down-u-me')).toBeOnTheScreen();
  });

  it('step down: PATCH member, refreshes /me, tells you, then goes back', async () => {
    list = { members: [{ ...priya, actions: ['make_member'] }, sam], owner_count: 2 };
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-step-down-u-me'));
    await pressAlert('Yes, step down');
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({
      method: 'PATCH',
      path: '/api/v1/members/u-me',
      body: { role: 'member' },
    });
    await waitFor(() => expect(lastAlert().title).toBe("You're now a member"));
    expect(lastAlert().text).toBe('You can no longer manage members.');
    expect(calls.filter((c) => c.path === '/api/v1/me').length).toBeGreaterThanOrEqual(1);
    expect(goBack).not.toHaveBeenCalled();
    await pressAlert('OK');
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('delete: DELETE, announces, and the person disappears', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    list = { members: [priya], owner_count: 1 };
    await pressAlert('Yes, delete');
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/api/v1/members/u-ravi');
    await waitFor(() => expect(screen.queryByText('Ravi Kumar')).toBeNull());
    expect(announceSpy).toHaveBeenCalledWith("Ravi Kumar's account was deleted.");
    expect(screen.getByText('People in this home (1)')).toBeOnTheScreen();
  });

  it('disables every action and shows a spinner on the row while one action runs', async () => {
    list = {
      members: [
        priya,
        ravi,
        { ...ravi, user_id: 'u-mia', name: 'Mia Das', email: 'mia@example.com' },
      ],
      owner_count: 1,
    };
    await renderScreen();
    let resolve!: (v: unknown) => void;
    override = (method) => (method === 'DELETE' ? new Promise((r) => (resolve = r)) : undefined);
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    await pressAlert('Yes, delete');
    await waitFor(() => expect(screen.queryByTestId('button-delete-account-u-ravi')).toBeNull());
    const other = screen.getByTestId('button-make-owner-u-mia');
    expect(other.props.accessibilityState).toMatchObject({ disabled: true });
    expect(
      screen.getByTestId('button-delete-account-u-mia').props.accessibilityState,
    ).toMatchObject({
      disabled: true,
    });
    list = { members: [priya], owner_count: 1 };
    await act(async () => resolve(apiResponse(204)));
    await waitFor(() => expect(screen.queryByText('Mia Das')).toBeNull());
  });
});

describe('MembersScreen refusals', () => {
  async function failDelete(status: number, code: string, message: string) {
    override = (method) =>
      method === 'DELETE' ? apiResponse(status, errorBody(code, message)) : undefined;
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    await pressAlert('Yes, delete');
  }

  it.each([
    [
      409,
      'last_owner',
      'A home needs at least one owner. Make someone else an owner before you step down.',
    ],
    [403, 'cannot_change_owner', "You can't change another owner's role. Only they can step down."],
    [403, 'cannot_delete_owner', "You can't delete another owner's account."],
  ])(
    '%s %s shows the server message under "Can\'t do that" and refreshes',
    async (status, code, message) => {
      await failDelete(status, code, message);
      await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
      expect(lastAlert().title).toBe("Can't do that");
      expect(lastAlert().text).toBe(message);
      const memberFetches = () =>
        calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/members');
      await waitFor(() => expect(memberFetches().length).toBeGreaterThanOrEqual(2));
    },
  );

  it('404 member_not_found says Already removed and refreshes', async () => {
    await failDelete(404, 'member_not_found', 'This person is no longer a member of this home.');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    expect(lastAlert().title).toBe('Already removed');
    expect(lastAlert().text).toBe('This person is no longer a member of this home.');
  });

  it('403 forbidden refetches /me, explains and goes back', async () => {
    await failDelete(403, 'forbidden', 'Only an owner of this home can do this.');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    expect(lastAlert().title).toBe("You're no longer an owner of this home.");
    await waitFor(() => expect(calls.some((c) => c.path === '/api/v1/me')).toBe(true));
    await pressAlert('OK');
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('429 shows the server message in a banner and does not refresh the list', async () => {
    await failDelete(429, 'rate_limited', 'Too many attempts. Try again in a minute.');
    expect(await screen.findByText('Too many attempts. Try again in a minute.')).toBeOnTheScreen();
    expect(alertSpy).toHaveBeenCalledTimes(1); // only the confirmation
    expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/members')).toHaveLength(1);
  });

  it('network error shows the offline banner and does not refresh the list', async () => {
    override = (method) =>
      method === 'DELETE' ? Promise.reject(new TypeError('Network request failed')) : undefined;
    await renderScreen();
    await fireEvent.press(screen.getByTestId('button-delete-account-u-ravi'));
    await pressAlert('Yes, delete');
    expect(
      await screen.findByText("Can't reach your home server. Check your connection."),
    ).toBeOnTheScreen();
    expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/members')).toHaveLength(1);
    expect(screen.getByText('Ravi Kumar')).toBeOnTheScreen(); // still there, actions usable again
    expect(screen.getByTestId('button-delete-account-u-ravi')).toBeOnTheScreen();
  });

  it('a 401 leaves the sign-out to the global handler (no alert, no banner)', async () => {
    await failDelete(401, 'not_authenticated', 'Please sign in again.');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Please sign in again.')).toBeNull();
  });
});

describe('MembersScreen pull to refresh', () => {
  it('refetches members, registration and me', async () => {
    await renderScreen();
    calls.length = 0;
    await act(async () => {
      screen.getByTestId('screen-members').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => {
      const paths = calls.map((c) => c.path);
      expect(paths).toEqual(
        expect.arrayContaining(['/api/v1/members', '/api/v1/server/registration', '/api/v1/me']),
      );
    });
  });
});
