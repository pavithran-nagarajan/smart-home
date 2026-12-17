import * as Keychain from 'react-native-keychain';

import { request } from '../../src/api/client';
import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { clearToken, getToken, setToken } from '../../src/auth/tokenStorage';
import { useAppLockStore } from '../../src/applock/appLockStore';
import { ServerLimitError, ServerStorageError } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { seedActiveServer, TEST_SERVER_ID } from '../testUtils';

const mocked = jest.mocked(Keychain);
const OTHER_ID = '7d1f2a3b-1111-4222-8333-444455556666';

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: null,
  user: {
    id: 'u1',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: null,
    created_at: '2026-12-12T10:00:00Z',
  },
  home: { server_id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', name: "Asha's Home", role: 'owner' },
};

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null, notice: null });
  seedActiveServer();
});

afterEach(() => {
  queryClient.clear(); // queries keep a garbage-collection timer that would hold Jest open
});

describe('authStore', () => {
  it('starts in booting', () => {
    expect(useAuthStore.getState().status).toBe('booting');
  });

  it('bootstrap with a token for the active server signs in', async () => {
    await setToken(TEST_SERVER_ID, 'stored');
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token: 'stored',
      tokenServerId: TEST_SERVER_ID,
    });
  });

  it('bootstrap without a token is signed out', async () => {
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
  });

  it('bootstrap reads only the active server token and leaves the others', async () => {
    await setToken(OTHER_ID, 'other');
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getToken(OTHER_ID)).resolves.toBe('other');
  });

  it('bootstrap with no active server signs out and keeps the token for the sweep', async () => {
    await setToken(TEST_SERVER_ID, 'stored');
    await useAuthStore.getState().bootstrap(null);
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('bootstrap with an old-format token (username "session") signs out', async () => {
    await Keychain.setGenericPassword('session', 'old', { service: 'smart-home.session' });
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('bootstrap treats a failed keychain read as signed out', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('reset device'));
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    warn.mockRestore();
  });

  it('signIn saves the token, sets state and seeds the me query', async () => {
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token: 'tok-1',
      tokenServerId: TEST_SERVER_ID,
    });
    await expect(getToken(TEST_SERVER_ID)).resolves.toBe('tok-1');
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({
      user: AUTH.user,
      home: AUTH.home,
    });
  });

  it('signIn drops the token when the active server changed since the request was sent', async () => {
    await useAuthStore.getState().signIn(AUTH, OTHER_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'booting', token: null });
    await expect(getToken(OTHER_ID)).resolves.toBeNull();
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
    await useAuthStore.getState().signIn(AUTH, null);
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('signIn still signs in when the keychain write fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('nope'));
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    expect(useAuthStore.getState().status).toBe('signedIn');
    warn.mockRestore();
  });

  it('signOut clears keychain, state and the query cache', async () => {
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('signOut clears only the current server token', async () => {
    await setToken(OTHER_ID, 'other');
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    await useAuthStore.getState().signOut();
    await expect(getToken(OTHER_ID)).resolves.toBe('other');
  });

  it('signOut still signs out when clearing the keychain fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    mocked.resetGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().status).toBe('signedOut');
    warn.mockRestore();
  });

  it('feeds the API client: bearer from the store, 401 signs out', async () => {
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({
        error: { code: 'not_authenticated', message: 'Please sign in again.' },
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(request('/api/v1/me')).rejects.toMatchObject({ status: 401 });
    const headers = (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBe('Bearer tok-1');
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    expect(useAuthStore.getState().notice).toEqual({
      message: "You've been signed out. Please sign in again.",
      tone: 'info',
    });
  });
});

describe('authStore notices', () => {
  beforeEach(async () => {
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
  });

  it('signOut(notice) keeps the notice and its tone for the Login page', async () => {
    await useAuthStore
      .getState()
      .signOut({ message: 'Your account has been deleted.', tone: 'info' });
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedOut',
      notice: { message: 'Your account has been deleted.', tone: 'info' },
    });
  });

  it('a plain Logout sets no notice and clears an older one', async () => {
    useAuthStore.setState({ notice: { message: 'old', tone: 'error' } });
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('a 401 from the server sets the generic signed-out notice (info tone)', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({
        error: { code: 'not_authenticated', message: 'Please sign in again.' },
      }),
    }) as unknown as typeof fetch;
    await expect(request('/api/v1/me')).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().notice).toEqual({
      message: "You've been signed out. Please sign in again.",
      tone: 'info',
    });
  });

  it('E9 after a failed removal of the active server uses the error tone', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 204,
      headers: { get: () => null },
    }) as unknown as typeof fetch;
    await expect(useAuthStore.getState().removeServer(TEST_SERVER_ID)).rejects.toBeDefined();
    expect(useAuthStore.getState().notice).toEqual({
      message: "Couldn't save the server on this phone. Try again.",
      tone: 'error',
    });
  });
});

const OLD_URL = 'http://192.168.1.20:8000';
const NEW_ID = '7d1f2a3b-1111-4222-8333-444455556666';
const NEW_URL = 'http://192.168.1.30:8000';
const THIRD_ID = '9c2e4d6f-2222-4333-8444-555566667777';
const THIRD_URL = 'http://192.168.1.40:8000';

const ME_B = {
  user: AUTH.user,
  home: { server_id: NEW_ID, name: 'Second Home', role: 'owner' },
};

interface Call {
  url: string;
  auth: string | undefined;
  method: string;
}

/** A fake fetch: `answer` decides per call; every call is recorded. */
function installFetch(answer: (call: Call) => unknown): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const call: Call = {
      url,
      auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
      method: init?.method ?? 'GET',
    };
    calls.push(call);
    const result = answer(call);
    if (result instanceof Error) throw result;
    return result;
  }) as unknown as typeof fetch;
  return calls;
}

const ok = (body?: unknown, status = 200) => ({
  ok: true,
  status,
  headers: { get: () => null },
  json: async () => body,
});
const fail = (status: number) => ({
  ok: false,
  status,
  headers: { get: () => null },
  json: async () => ({ error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
});
const serverInfo = (id: string) =>
  ok({ product: 'smart-home-server', api_version: 1, server_id: id });

function seedTwoServers() {
  const now = '2026-12-13T10:00:00Z';
  useServerStore.setState({
    status: 'ready',
    activeServerId: TEST_SERVER_ID,
    servers: [
      {
        id: TEST_SERVER_ID,
        baseUrl: OLD_URL,
        homeName: "Asha's Home",
        addedAt: now,
        lastUsedAt: now,
      },
      { id: NEW_ID, baseUrl: NEW_URL, homeName: 'Second Home', addedAt: now, lastUsedAt: now },
    ],
  });
}

describe('authStore.openServer', () => {
  beforeEach(async () => {
    seedTwoServers();
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    jest.clearAllMocks();
  });

  it('choosing the active server returns same, keeps the session and updates the address', async () => {
    const calls = installFetch(() => ok());
    const result = await useAuthStore
      .getState()
      .openServer({ serverId: TEST_SERVER_ID, baseUrl: 'http://homeserver.ts.net' });
    expect(result).toBe('same');
    expect(calls).toEqual([]);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
    expect(useServerStore.getState().activeServer()?.baseUrl).toBe('http://homeserver.ts.net');
    await expect(getToken(TEST_SERVER_ID)).resolves.toBe('tok-1');
  });

  it('opens a server with a working sign-in: signedIn, probe uses its own token, me is seeded', async () => {
    await setToken(NEW_ID, 'tok-B');
    const calls = installFetch(() => ok(ME_B));
    const result = await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(result).toBe('signedIn');
    expect(calls).toEqual([{ url: `${NEW_URL}/api/v1/me`, auth: 'Bearer tok-B', method: 'GET' }]);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token: 'tok-B',
      tokenServerId: NEW_ID,
      notice: null,
    });
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual(ME_B);
  });

  it('opening a saved server is not a login: it requests no fingerprint offer', async () => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => ok(ME_B));
    useAppLockStore.setState({ pendingOffer: false });
    await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
  });

  it('does not revoke the old server session and keeps its token', async () => {
    await setToken(NEW_ID, 'tok-B');
    const calls = installFetch(() => ok(ME_B));
    await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(calls.some((c) => c.url.endsWith('/auth/logout'))).toBe(false);
    expect(calls.every((c) => c.url.startsWith(NEW_URL))).toBe(true);
    await expect(getToken(TEST_SERVER_ID)).resolves.toBe('tok-1');
  });

  it('a 401 probe deletes that token and opens Login with the session-ended notice naming the server', async () => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => fail(401));
    const result = await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(result).toBe('signedOut');
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedOut',
      token: null,
      tokenServerId: null,
      notice: {
        tone: 'info',
        message:
          'Your sign-in to Second Home has ended. Your account may have been removed. Please sign in again.',
      },
    });
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
  });

  it('the notice names an unnamed server by its address', async () => {
    useServerStore.setState({
      servers: useServerStore
        .getState()
        .servers.map((s) => (s.id === NEW_ID ? { ...s, homeName: null } : s)),
    });
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => fail(401));
    await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(useAuthStore.getState().notice?.message).toContain(
      'Your sign-in to http://192.168.1.30:8000 has',
    );
  });

  it.each([
    ['a network error', new TypeError('Network request failed')],
    ['a 500', fail(500)],
    ['a 403', fail(403)],
  ])('%s on the probe keeps the token and opens Home (offline)', async (_name, answer) => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => answer);
    const result = await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(result).toBe('signedIn');
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-B' });
    await expect(getToken(NEW_ID)).resolves.toBe('tok-B');
  });

  it('with no stored token it opens Login with no notice and makes no request', async () => {
    const calls = installFetch(() => ok());
    const result = await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(result).toBe('signedOut');
    expect(calls).toEqual([]);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', notice: null });
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
  });

  it('throws E11 before anything changes when the cap would be exceeded', async () => {
    const now = '2026-12-13T10:00:00Z';
    useServerStore.setState({
      servers: Array.from({ length: 20 }, (_, i) => ({
        id: i === 0 ? TEST_SERVER_ID : `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        baseUrl: `http://10.0.0.${i}:8000`,
        homeName: null,
        addedAt: now,
        lastUsedAt: now,
      })),
    });
    const calls = installFetch(() => ok());
    await expect(
      useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL }),
    ).rejects.toBeInstanceOf(ServerLimitError);
    expect(calls).toEqual([]);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
  });

  it('E9 leaves the old server active and signed in', async () => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => ok(ME_B));
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(
      useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL }),
    ).rejects.toBeInstanceOf(ServerStorageError);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token: 'tok-1',
      tokenServerId: TEST_SERVER_ID,
    });
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toMatchObject({
      home: { server_id: TEST_SERVER_ID },
    });
  });

  it('cancels running queries before the server changes, and clears the cache', async () => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => ok(ME_B));
    queryClient.setQueryData(['members'], { stale: true });
    const order: string[] = [];
    const cancel = jest.spyOn(queryClient, 'cancelQueries').mockImplementation(async () => {
      order.push(`cancel active=${useServerStore.getState().activeServerId}`);
    });
    await useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(order).toEqual([`cancel active=${TEST_SERVER_ID}`]);
    expect(queryClient.getQueryData(['members'])).toBeUndefined();
    cancel.mockRestore();
  });

  it('deletes the token of an entry dropped because it used the same address', async () => {
    await setToken(NEW_ID, 'tok-B');
    installFetch(() => ok(ME_B));
    await useAuthStore.getState().openServer({ serverId: THIRD_ID, baseUrl: NEW_URL });
    expect(useServerStore.getState().servers.map((s) => s.id)).not.toContain(NEW_ID);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(getToken(NEW_ID)).resolves.toBeNull();
  });

  it('A to B to C to A with all three tokens stored: three probes, never signed out', async () => {
    const now = '2026-12-13T10:00:00Z';
    useServerStore.setState({
      servers: [
        ...useServerStore.getState().servers,
        { id: THIRD_ID, baseUrl: THIRD_URL, homeName: 'Third', addedAt: now, lastUsedAt: now },
      ],
    });
    await setToken(NEW_ID, 'tok-B');
    await setToken(THIRD_ID, 'tok-C');
    const meFor = (id: string) => ({
      user: AUTH.user,
      home: { server_id: id, name: 'x', role: 'owner' },
    });
    const calls = installFetch((c) =>
      ok(
        meFor(
          c.url.startsWith(NEW_URL)
            ? NEW_ID
            : c.url.startsWith(THIRD_URL)
              ? THIRD_ID
              : TEST_SERVER_ID,
        ),
      ),
    );
    const statuses: string[] = [];
    const unsubscribe = useAuthStore.subscribe((state) => statuses.push(state.status));
    const auth = useAuthStore.getState();
    for (const [serverId, baseUrl, token] of [
      [NEW_ID, NEW_URL, 'tok-B'],
      [THIRD_ID, THIRD_URL, 'tok-C'],
      [TEST_SERVER_ID, OLD_URL, 'tok-1'],
    ] as const) {
      await expect(auth.openServer({ serverId, baseUrl })).resolves.toBe('signedIn');
      const state = useAuthStore.getState();
      expect(state.tokenServerId).toBe(useServerStore.getState().activeServerId);
      expect(state.token).toBe(token);
    }
    unsubscribe();
    expect(calls.map((c) => c.auth)).toEqual(['Bearer tok-B', 'Bearer tok-C', 'Bearer tok-1']);
    expect(statuses).not.toContain('signedOut');
  });

  it('a second call while one runs is rejected', async () => {
    await setToken(NEW_ID, 'tok-B');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = jest.fn(async () => {
      await gate;
      return ok(ME_B);
    }) as unknown as typeof fetch;
    const first = useAuthStore.getState().openServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    await expect(
      useAuthStore.getState().openServer({ serverId: THIRD_ID, baseUrl: THIRD_URL }),
    ).rejects.toThrow();
    release();
    await expect(first).resolves.toBe('signedIn');
  });
});

describe('authStore.removeServer', () => {
  beforeEach(async () => {
    seedTwoServers();
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    await setToken(NEW_ID, 'tok-B');
    jest.clearAllMocks();
  });

  it('a non-active reachable server: server-info, then revoke with its token, then forgotten', async () => {
    const calls = installFetch((c) =>
      c.url.endsWith('/server-info') ? serverInfo(NEW_ID) : ok(undefined, 204),
    );
    await useAuthStore.getState().removeServer(NEW_ID);
    expect(calls).toEqual([
      { url: `${NEW_URL}/api/v1/server-info`, auth: undefined, method: 'GET' },
      { url: `${NEW_URL}/api/v1/auth/logout`, auth: 'Bearer tok-B', method: 'POST' },
    ]);
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([TEST_SERVER_ID]);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
  });

  it('a non-active server whose address now answers with another server_id gets no revoke', async () => {
    const calls = installFetch(() => serverInfo(THIRD_ID));
    await useAuthStore.getState().removeServer(NEW_ID);
    expect(calls.map((c) => c.url)).toEqual([`${NEW_URL}/api/v1/server-info`]);
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([TEST_SERVER_ID]);
  });

  it('an unreachable non-active server gets no revoke but is forgotten', async () => {
    const calls = installFetch(() => new TypeError('Network request failed'));
    await useAuthStore.getState().removeServer(NEW_ID);
    expect(calls.map((c) => c.url)).toEqual([`${NEW_URL}/api/v1/server-info`]);
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([TEST_SERVER_ID]);
  });

  it('the active server: server-info check, then revoke, then the no-server phase without a signedOut render', async () => {
    const calls = installFetch((c) =>
      c.url.endsWith('/server-info') ? serverInfo(TEST_SERVER_ID) : ok(undefined, 204),
    );
    const states: string[] = [];
    const unsubscribe = useAuthStore.subscribe((state) => states.push(state.status));
    const activeAtFirstChange: (string | null)[] = [];
    const unsubscribeServers = useServerStore.subscribe((state) =>
      activeAtFirstChange.push(state.activeServerId),
    );
    await useAuthStore.getState().removeServer(TEST_SERVER_ID);
    unsubscribe();
    unsubscribeServers();
    expect(calls).toEqual([
      { url: `${OLD_URL}/api/v1/server-info`, auth: undefined, method: 'GET' },
      { url: `${OLD_URL}/api/v1/auth/logout`, auth: 'Bearer tok-1', method: 'POST' },
    ]);
    expect(activeAtFirstChange[0]).toBeNull(); // the list is written first: no Login flash
    expect(useServerStore.getState().activeServerId).toBeNull();
    expect(states).toEqual(['signedOut']);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedOut',
      token: null,
      notice: null,
    });
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    await expect(getToken(NEW_ID)).resolves.toBe('tok-B');
  });

  it('the active server whose address now answers as another server gets no token', async () => {
    const calls = installFetch(() => serverInfo(THIRD_ID));
    await useAuthStore.getState().removeServer(TEST_SERVER_ID);
    expect(calls.map((c) => c.url)).toEqual([`${OLD_URL}/api/v1/server-info`]);
    expect(useServerStore.getState().activeServerId).toBeNull();
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
  });

  it('the active server is forgotten even when the logout call fails', async () => {
    installFetch(() => new TypeError('Network request failed'));
    await useAuthStore.getState().removeServer(TEST_SERVER_ID);
    expect(useServerStore.getState().activeServerId).toBeNull();
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
  });

  it('E9 on a non-active server: rethrown, the row stays, its token is gone', async () => {
    installFetch(() => new TypeError('Network request failed'));
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('keystore'));
    await expect(useAuthStore.getState().removeServer(NEW_ID)).rejects.toBeInstanceOf(
      ServerStorageError,
    );
    expect(useServerStore.getState().servers.map((s) => s.id)).toContain(NEW_ID);
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
  });

  it('E9 on the active server: signed out on that server with the error notice, rethrown', async () => {
    installFetch(() => ok(undefined, 204));
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('keystore'));
    await expect(useAuthStore.getState().removeServer(TEST_SERVER_ID)).rejects.toBeInstanceOf(
      ServerStorageError,
    );
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedOut',
      notice: { tone: 'error' },
    });
  });

  it('an unknown id is a no-op', async () => {
    const calls = installFetch(() => ok());
    await useAuthStore.getState().removeServer(THIRD_ID);
    expect(calls).toEqual([]);
    expect(useServerStore.getState().servers).toHaveLength(2);
  });
});

describe('authStore.signOutEverywhere', () => {
  const NOTICE = { message: 'Fingerprint unlock was turned off.', tone: 'info' as const };
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  beforeEach(async () => {
    seedTwoServers();
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    await setToken(NEW_ID, 'tok-B');
    queryClient.setQueryData(ME_QUERY_KEY, { cached: true });
    jest.clearAllMocks();
  });

  it('deletes every saved server token before it resolves and signs out with the notice', async () => {
    installFetch(() => new TypeError('Network request failed'));
    await useAuthStore.getState().signOutEverywhere(NOTICE);
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedOut',
      token: null,
      tokenServerId: null,
      notice: NOTICE,
    });
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('keeps the server list and the active server', async () => {
    installFetch(() => new TypeError('Network request failed'));
    await useAuthStore.getState().signOutEverywhere(NOTICE);
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([TEST_SERVER_ID, NEW_ID]);
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
  });

  it('revokes each token only after server-info answers with the same server id', async () => {
    const calls = installFetch((c) => {
      if (c.url === `${OLD_URL}/api/v1/server-info`) return serverInfo(TEST_SERVER_ID);
      if (c.url === `${NEW_URL}/api/v1/server-info`) return serverInfo(THIRD_ID); // another server now
      return ok(undefined, 204);
    });
    await useAuthStore.getState().signOutEverywhere(NOTICE);
    await flush();
    expect(calls).toEqual(
      expect.arrayContaining([
        { url: `${OLD_URL}/api/v1/server-info`, auth: undefined, method: 'GET' },
        { url: `${OLD_URL}/api/v1/auth/logout`, auth: 'Bearer tok-1', method: 'POST' },
        { url: `${NEW_URL}/api/v1/server-info`, auth: undefined, method: 'GET' },
      ]),
    );
    expect(calls.filter((c) => c.url.endsWith('/auth/logout')).map((c) => c.url)).toEqual([
      `${OLD_URL}/api/v1/auth/logout`,
    ]);
  });

  it('sends no request for a server with no token', async () => {
    await clearToken(NEW_ID);
    const calls = installFetch(() => ok(undefined, 204));
    await useAuthStore.getState().signOutEverywhere(NOTICE);
    await flush();
    expect(calls.map((c) => c.url).filter((u) => u.startsWith(NEW_URL))).toEqual([]);
  });

  it('never throws when every server is unreachable', async () => {
    installFetch(() => new TypeError('Network request failed'));
    await expect(useAuthStore.getState().signOutEverywhere(NOTICE)).resolves.toBeUndefined();
    await flush();
  });

  it('works when the user is already signed out (tokens of other servers still go)', async () => {
    useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
    installFetch(() => new TypeError('Network request failed'));
    await useAuthStore.getState().signOutEverywhere(NOTICE);
    await expect(getToken(NEW_ID)).resolves.toBeNull();
    await expect(getToken(TEST_SERVER_ID)).resolves.toBeNull();
  });
});
