import * as Keychain from 'react-native-keychain';

import { request } from '../../src/api/client';
import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { getSession, setSession } from '../../src/auth/tokenStorage';
import { ServerStorageError } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { seedActiveServer, TEST_SERVER_ID } from '../testUtils';

const mocked = jest.mocked(Keychain);

const AUTH: AuthOut = {
  access_token: 'tok-1',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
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

describe('authStore', () => {
  it('starts in booting', () => {
    expect(useAuthStore.getState().status).toBe('booting');
  });

  it('bootstrap with a token for the active server signs in', async () => {
    await setSession(TEST_SERVER_ID, 'stored');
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

  it('bootstrap with a token for another server signs out and clears it', async () => {
    await setSession('7d1f2a3b-1111-4222-8333-444455556666', 'other');
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getSession()).resolves.toBeNull();
  });

  it('bootstrap with no active server signs out and clears the token', async () => {
    await setSession(TEST_SERVER_ID, 'stored');
    await useAuthStore.getState().bootstrap(null);
    expect(useAuthStore.getState().status).toBe('signedOut');
    await expect(getSession()).resolves.toBeNull();
  });

  it('bootstrap with an old-format token (username "session") signs out', async () => {
    await Keychain.setGenericPassword('session', 'old', { service: 'smart-home.session' });
    await useAuthStore.getState().bootstrap(TEST_SERVER_ID);
    expect(useAuthStore.getState().status).toBe('signedOut');
    await expect(getSession()).resolves.toBeNull();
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
    await expect(getSession()).resolves.toEqual({ serverId: TEST_SERVER_ID, token: 'tok-1' });
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({
      user: AUTH.user,
      home: AUTH.home,
    });
  });

  it('signIn drops the token when the active server changed since the request was sent', async () => {
    await useAuthStore.getState().signIn(AUTH, '7d1f2a3b-1111-4222-8333-444455556666');
    expect(useAuthStore.getState()).toMatchObject({ status: 'booting', token: null });
    await expect(getSession()).resolves.toBeNull();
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
    await expect(getSession()).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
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

  it('E9 after a failed server switch still uses the error tone', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(
      useAuthStore.getState().switchToServer({
        serverId: '7d1f2a3b-1111-4222-8333-444455556666',
        baseUrl: 'http://10.0.0.9:8000',
      }),
    ).rejects.toBeDefined();
    expect(useAuthStore.getState().notice).toEqual({
      message: "Couldn't save the server on this phone. Try again.",
      tone: 'error',
    });
  });
});

describe('authStore.switchToServer', () => {
  const OLD_URL = 'http://192.168.1.20:8000';
  const NEW_ID = '7d1f2a3b-1111-4222-8333-444455556666';
  const NEW_URL = 'http://192.168.1.30:8000';
  const fetchMock = jest.fn();

  beforeEach(async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 204, headers: { get: () => null } });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    seedActiveServer(OLD_URL);
    await useAuthStore.getState().signIn(AUTH, TEST_SERVER_ID);
    jest.clearAllMocks();
  });

  it('revokes on the OLD server with the OLD token, then signs out, then activates the new one', async () => {
    const order: string[] = [];
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      order.push(`fetch ${url} active=${useServerStore.getState().activeServerId}`);
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
      return { ok: true, status: 204, headers: { get: () => null } };
    });
    const originalSave = useServerStore.getState().saveAndActivate;
    const saveSpy = jest.fn(async (t: { serverId: string; baseUrl: string }) => {
      order.push(`save status=${useAuthStore.getState().status}`);
      await originalSave(t);
    });
    useServerStore.setState({ saveAndActivate: saveSpy });
    queryClient.setQueryData(['other'], 1);

    const result = await useAuthStore
      .getState()
      .switchToServer({ serverId: NEW_ID, baseUrl: NEW_URL });

    expect(result).toBe('switched');
    expect(order).toEqual([
      `fetch ${OLD_URL}/api/v1/auth/logout active=${TEST_SERVER_ID}`,
      'save status=signedOut',
    ]);
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    expect(queryClient.getQueryData(['other'])).toBeUndefined();
    await expect(getSession()).resolves.toBeNull();
    useServerStore.setState({ saveAndActivate: originalSave });
  });

  it('still switches when the logout call fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const result = await useAuthStore
      .getState()
      .switchToServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(result).toBe('switched');
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
    await expect(getSession()).resolves.toBeNull();
  });

  it('the old token never reaches the new server', async () => {
    await useAuthStore.getState().switchToServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls).toEqual([`${OLD_URL}/api/v1/auth/logout`]);
  });

  it('choosing the active server returns same, keeps the session and updates the address', async () => {
    const result = await useAuthStore
      .getState()
      .switchToServer({ serverId: TEST_SERVER_ID, baseUrl: 'http://homeserver.ts.net' });
    expect(result).toBe('same');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
    expect(useServerStore.getState().activeServer()?.baseUrl).toBe('http://homeserver.ts.net');
    await expect(getSession()).resolves.toEqual({ serverId: TEST_SERVER_ID, token: 'tok-1' });
  });

  it('a failed save leaves the user signed out on the old server and rethrows', async () => {
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await expect(
      useAuthStore.getState().switchToServer({ serverId: NEW_ID, baseUrl: NEW_URL }),
    ).rejects.toBeInstanceOf(ServerStorageError);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    expect(useServerStore.getState().activeServerId).toBe(TEST_SERVER_ID);
    expect(useServerStore.getState().activeServer()?.baseUrl).toBe(OLD_URL);
  });

  it('when signed out it skips the logout call', async () => {
    await useAuthStore.getState().signOut();
    fetchMock.mockClear();
    await useAuthStore.getState().switchToServer({ serverId: NEW_ID, baseUrl: NEW_URL });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useServerStore.getState().activeServerId).toBe(NEW_ID);
  });
});
