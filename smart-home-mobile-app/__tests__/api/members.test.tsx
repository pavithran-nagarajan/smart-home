import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { deleteMyAccount } from '../../src/api/account';
import { setClientHooks } from '../../src/api/client';
import {
  changeRole,
  deleteMember,
  getMembers,
  MEMBERS_QUERY_KEY,
  useMembers,
} from '../../src/api/members';
import { ME_QUERY_KEY } from '../../src/api/me';
import {
  getRegistration,
  getRegistrationStatus,
  REGISTRATION_QUERY_KEY,
  REGISTRATION_STATUS_QUERY_KEY,
  setRegistration,
  useRegistration,
  useRegistrationStatus,
} from '../../src/api/registration';
import type { MeOut, MembersOut } from '../../src/api/types';
import { apiResponse } from '../testUtils';

const BASE = 'https://api.test.example';
const fetchMock = jest.fn();

function lastCall() {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [
    string,
    RequestInit,
  ];
  return { url, init, headers: init.headers as Record<string, string> };
}

const ME_OWNER: MeOut = {
  user: { id: 'u1', name: 'Asha', email: 'a@example.com', phone: null, created_at: 'x' },
  home: { server_id: 's', name: 'Home', role: 'owner' },
};
const MEMBERS: MembersOut = { members: [], owner_count: 1 };

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  setClientHooks({
    getActiveServer: () => ({ id: 'srv', baseUrl: BASE }),
    getSession: () => ({ serverId: 'srv', token: 'tok' }),
    onUnauthorized: jest.fn(),
  });
});

describe('members api', () => {
  it('query key', () => {
    expect(MEMBERS_QUERY_KEY).toEqual(['members']);
  });

  it('getMembers: GET /members with the bearer', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, MEMBERS));
    await expect(getMembers()).resolves.toEqual(MEMBERS);
    const { url, init, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/members`);
    expect(init.method).toBe('GET');
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('changeRole: PATCH /members/{id} with the role', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, {}));
    await changeRole('u-2', 'owner');
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/members/u-2`);
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe('{"role":"owner"}');
  });

  it('deleteMember: DELETE /members/{id}, resolves on 204', async () => {
    fetchMock.mockResolvedValue(apiResponse(204));
    await expect(deleteMember('u-2')).resolves.toBeUndefined();
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/members/u-2`);
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
  });
});

describe('account api', () => {
  it('deleteMyAccount: POST /me/delete with the password in the body only', async () => {
    fetchMock.mockResolvedValue(apiResponse(204));
    await expect(deleteMyAccount('secret-pw')).resolves.toBeUndefined();
    const { url, init, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/me/delete`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"password":"secret-pw"}');
    expect(url).not.toContain('secret-pw');
    expect(JSON.stringify(headers)).not.toContain('secret-pw');
  });
});

describe('registration api', () => {
  it('query keys', () => {
    expect(REGISTRATION_QUERY_KEY).toEqual(['registration']);
    expect(REGISTRATION_STATUS_QUERY_KEY).toEqual(['registrationStatus']);
  });

  it('getRegistration: GET /server/registration with the bearer', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { open: true, locked: false }));
    await getRegistration();
    const { url, init, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/server/registration`);
    expect(init.method).toBe('GET');
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('setRegistration: PUT /server/registration with open', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { open: false, locked: false }));
    await setRegistration(false);
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/server/registration`);
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"open":false}');
  });

  it('getRegistrationStatus is public: auth false, no bearer', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { open: false }));
    await expect(getRegistrationStatus()).resolves.toEqual({ open: false });
    const { url, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/auth/registration`);
    expect(headers.Authorization).toBeUndefined();
  });
});

function makeWrapper(client: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

function newClient(me: MeOut | undefined) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  if (me) client.setQueryData(ME_QUERY_KEY, me);
  return client;
}

describe('query hooks', () => {
  it('useMembers and useRegistration fetch for an owner', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith('/members')
          ? apiResponse(200, MEMBERS)
          : apiResponse(200, { open: true, locked: false }),
      ),
    );
    const client = newClient(ME_OWNER);
    const members = await renderHook(() => useMembers(), { wrapper: makeWrapper(client) });
    const registration = await renderHook(() => useRegistration(), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(members.result.current.data).toEqual(MEMBERS));
    await waitFor(() =>
      expect(registration.result.current.data).toEqual({ open: true, locked: false }),
    );
  });

  it('do not fetch for a member (the server would refuse)', async () => {
    const client = newClient({ ...ME_OWNER, home: { ...ME_OWNER.home, role: 'member' } });
    const members = await renderHook(() => useMembers(), { wrapper: makeWrapper(client) });
    const registration = await renderHook(() => useRegistration(), {
      wrapper: makeWrapper(client),
    });
    expect(members.result.current.fetchStatus).toBe('idle');
    expect(registration.result.current.fetchStatus).toBe('idle');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('useRegistrationStatus tries once, even when the call fails', async () => {
    fetchMock.mockResolvedValue(apiResponse(404, { error: { code: 'not_found', message: 'x' } }));
    const client = new QueryClient(); // default retry would be 3; the hook must override it
    const { result } = await renderHook(() => useRegistrationStatus(), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
