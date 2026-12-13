import * as Keychain from 'react-native-keychain';

import { request } from '../../src/api/client';
import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { getToken, setToken } from '../../src/auth/tokenStorage';
import { useAuthStore } from '../../src/store/authStore';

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
  home: { id: 'h1', name: "Asha's Home", role: 'owner' },
};

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  useAuthStore.setState({ status: 'booting', token: null });
});

describe('authStore', () => {
  it('starts in booting', () => {
    expect(useAuthStore.getState().status).toBe('booting');
  });

  it('bootstrap with a stored token signs in', async () => {
    await setToken('stored');
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'stored' });
  });

  it('bootstrap without a token is signed out', async () => {
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
  });

  it('bootstrap treats a failed keychain read as signed out', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.getGenericPassword.mockRejectedValueOnce(new Error('reset device'));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    warn.mockRestore();
  });

  it('signIn saves the token, sets state and seeds the me query', async () => {
    await useAuthStore.getState().signIn(AUTH);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-1' });
    await expect(getToken()).resolves.toBe('tok-1');
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({
      user: AUTH.user,
      homes: [AUTH.home],
    });
  });

  it('signIn still signs in when the keychain write fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('nope'));
    await useAuthStore.getState().signIn(AUTH);
    expect(useAuthStore.getState().status).toBe('signedIn');
    warn.mockRestore();
  });

  it('signOut clears keychain, state and the query cache', async () => {
    await useAuthStore.getState().signIn(AUTH);
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getToken()).resolves.toBeNull();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
  });

  it('signOut still signs out when clearing the keychain fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await useAuthStore.getState().signIn(AUTH);
    mocked.resetGenericPassword.mockRejectedValueOnce(new Error('boom'));
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().status).toBe('signedOut');
    warn.mockRestore();
  });

  it('feeds the API client: bearer from the store, 401 signs out', async () => {
    await useAuthStore.getState().signIn(AUTH);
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
  });
});
