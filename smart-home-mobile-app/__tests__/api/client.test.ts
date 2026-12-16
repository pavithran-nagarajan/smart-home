import { login, logout, register } from '../../src/api/auth';
import {
  ApiError,
  NetworkError,
  NoServerError,
  request,
  setClientHooks,
} from '../../src/api/client';
import { getMe } from '../../src/api/me';
import { shouldRetry } from '../../src/api/queryClient';

const BASE = 'https://api.test.example';
const fetchMock = jest.fn();
const onUnauthorized = jest.fn();
let token: string | null = null;
let tokenServerId = 'srv-a';
let activeServer: { id: string; baseUrl: string } | null = { id: 'srv-a', baseUrl: BASE };

function jsonResponse(status: number, body?: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  onUnauthorized.mockReset();
  token = null;
  tokenServerId = 'srv-a';
  activeServer = { id: 'srv-a', baseUrl: BASE };
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  setClientHooks({
    getActiveServer: () => activeServer,
    getSession: () => (token ? { serverId: tokenServerId, token } : null),
    onUnauthorized,
  });
});

function lastCall() {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, init, headers: init.headers as Record<string, string> };
}

describe('request', () => {
  it('sends JSON headers, body and the bearer token', async () => {
    token = 'tok123';
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));
    const out = await request<{ ok: boolean }>('/x', { method: 'POST', body: { a: 1 } });
    const { url, init, headers } = lastCall();
    expect(out).toEqual({ ok: true });
    expect(url).toBe(`${BASE}/x`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Accept).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer tok123');
  });

  it('omits the bearer header when auth is false', async () => {
    token = 'tok123';
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x', { auth: false });
    expect(lastCall().headers.Authorization).toBeUndefined();
  });

  it('omits the bearer header when there is no token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x');
    expect(lastCall().headers.Authorization).toBeUndefined();
  });

  it('resolves undefined on 204', async () => {
    fetchMock.mockResolvedValue(jsonResponse(204));
    await expect(request('/x', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('maps an error body to ApiError with fields', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(422, {
        error: { code: 'validation_error', message: 'Bad.', fields: { email: 'Invalid.' } },
      }),
    );
    const err = (await request('/x', { auth: false }).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 422,
      code: 'validation_error',
      message: 'Bad.',
      fields: { email: 'Invalid.' },
    });
  });

  it('reads Retry-After on 429', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        429,
        { error: { code: 'rate_limited', message: 'Too many attempts.' } },
        { 'Retry-After': '42' },
      ),
    );
    const err = (await request('/x', { auth: false }).catch((e: unknown) => e)) as ApiError;
    expect(err.retryAfter).toBe(42);
    expect(err.fields).toBeUndefined();
  });

  it('falls back to a generic ApiError for a non-JSON error body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(502));
    const err = (await request('/x').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, code: 'unknown_error' });
  });

  it('triggers the sign-out hook on 401 for authenticated calls', async () => {
    token = 't';
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
    );
    await expect(request('/x')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not trigger the hook on 401 when auth is false (login form handles it)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: 'invalid_credentials', message: 'nope' } }),
    );
    await expect(request('/x', { auth: false })).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not trigger the hook on other errors', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(500, { error: { code: 'internal_error', message: 'x' } }),
    );
    await expect(request('/x')).rejects.toMatchObject({ status: 500 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('maps a fetch failure to NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(request('/x')).rejects.toBeInstanceOf(NetworkError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  describe('timeout', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('aborts after 10 s and throws NetworkError', async () => {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = request('/x').catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(9_999);
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(2);
      expect(await result).toBeInstanceOf(NetworkError);
    });

    it('honours a custom timeout', async () => {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = request('/x', { timeoutMs: 5_000 }).catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(5_001);
      expect(await result).toBeInstanceOf(NetworkError);
    });
  });
});

describe('request: servers and tokens', () => {
  it('takes the base URL from the active server', async () => {
    activeServer = { id: 'srv-a', baseUrl: 'http://192.168.1.20:8000/api-prefix' };
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x');
    expect(lastCall().url).toBe('http://192.168.1.20:8000/api-prefix/x');
  });

  it('throws NoServerError without an active server', async () => {
    activeServer = null;
    await expect(request('/x')).rejects.toBeInstanceOf(NoServerError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('attaches the token only when it was issued by the active server', async () => {
    token = 'tok';
    tokenServerId = 'srv-b';
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x');
    expect(lastCall().headers.Authorization).toBeUndefined();
  });

  it('an explicit baseUrl never carries a token and rejects auth: true', async () => {
    token = 'tok';
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x', { baseUrl: 'http://10.0.0.9:8000', auth: false });
    expect(lastCall().url).toBe('http://10.0.0.9:8000/x');
    expect(lastCall().headers.Authorization).toBeUndefined();
    await expect(request('/x', { baseUrl: 'http://10.0.0.9:8000' })).rejects.toThrow();
    await expect(request('/x', { baseUrl: 'http://10.0.0.9:8000', auth: true })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('an explicit baseUrl works without any active server', async () => {
    activeServer = null;
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    await request('/x', { baseUrl: 'http://10.0.0.9:8000', auth: false });
    expect(lastCall().url).toBe('http://10.0.0.9:8000/x');
  });

  it('a 401 on a request that carried no token does not sign out', async () => {
    token = 'tok';
    tokenServerId = 'srv-b'; // not attached
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
    );
    await expect(request('/x')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('typed endpoints', () => {
  it('register posts to /auth/register without a bearer', async () => {
    token = 'old';
    fetchMock.mockResolvedValue(jsonResponse(201, { access_token: 'a' }));
    await register({ name: 'A', email: 'a@b.co', password: 'password1' });
    const { url, init, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/auth/register`);
    expect(init.method).toBe('POST');
    expect(headers.Authorization).toBeUndefined();
  });

  it('login posts credentials', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { access_token: 'a' }));
    await login({ email: 'a@b.co', password: 'pw' });
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/auth/login`);
    expect(JSON.parse(init.body as string)).toEqual({ email: 'a@b.co', password: 'pw' });
  });

  it('logout posts with the bearer and a 5 s timeout', async () => {
    jest.useFakeTimers();
    try {
      token = 'tok';
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = logout().catch((e: unknown) => e);
      const { url, headers } = lastCall();
      expect(url).toBe(`${BASE}/api/v1/auth/logout`);
      expect(headers.Authorization).toBe('Bearer tok');
      await jest.advanceTimersByTimeAsync(5_001);
      expect(await result).toBeInstanceOf(NetworkError);
    } finally {
      jest.useRealTimers();
    }
  });

  it('getMe gets /me with the bearer', async () => {
    token = 'tok';
    fetchMock.mockResolvedValue(jsonResponse(200, { user: {}, home: {} }));
    await getMe();
    const { url, headers } = lastCall();
    expect(url).toBe(`${BASE}/api/v1/me`);
    expect(headers.Authorization).toBe('Bearer tok');
  });
});

describe('request methods for user management', () => {
  it.each(['PATCH', 'PUT', 'DELETE'] as const)('sends %s with its body', async (method) => {
    token = 'tok';
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true }));
    await request('/x', { method, body: { a: 1 } });
    const { init, headers } = lastCall();
    expect(init.method).toBe(method);
    expect(init.body).toBe('{"a":1}');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('DELETE without a body sends no Content-Type and resolves undefined on 204', async () => {
    token = 'tok';
    fetchMock.mockResolvedValue(jsonResponse(204));
    await expect(request('/x', { method: 'DELETE' })).resolves.toBeUndefined();
    expect(lastCall().headers['Content-Type']).toBeUndefined();
  });

  it.each([
    [403, 'cannot_delete_owner'],
    [404, 'member_not_found'],
    [409, 'last_owner'],
  ])('a %s never signs the user out', async (status, code) => {
    token = 'tok';
    fetchMock.mockResolvedValue(jsonResponse(status, { error: { code, message: 'Refused.' } }));
    await expect(request('/x', { method: 'DELETE' })).rejects.toMatchObject({ status, code });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('a 401 on a PATCH that carried the token signs out', async () => {
    token = 'tok';
    fetchMock.mockResolvedValue(
      jsonResponse(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } }),
    );
    await expect(request('/x', { method: 'PATCH', body: {} })).rejects.toMatchObject({
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe('shouldRetry', () => {
  it('retries network errors twice', () => {
    expect(shouldRetry(0, new NetworkError())).toBe(true);
    expect(shouldRetry(1, new NetworkError())).toBe(true);
    expect(shouldRetry(2, new NetworkError())).toBe(false);
  });

  it('never retries 4xx', () => {
    expect(shouldRetry(0, new ApiError(401, 'not_authenticated', 'x'))).toBe(false);
    expect(shouldRetry(0, new ApiError(429, 'rate_limited', 'x'))).toBe(false);
  });

  it('retries 5xx', () => {
    expect(shouldRetry(0, new ApiError(500, 'internal_error', 'x'))).toBe(true);
  });
});

describe('request with an explicit session', () => {
  const OTHER = 'https://other.test.example';

  it('sends that bearer to the explicit address and never calls onUnauthorized on 401', async () => {
    token = 'active-token';
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { code: 'x', message: 'y' } }));
    await expect(
      request('/x', {
        baseUrl: OTHER,
        auth: false,
        session: { serverId: 'srv-b', token: 'tok-b' },
      }),
    ).rejects.toMatchObject({ status: 401 });
    const { url, headers } = lastCall();
    expect(url).toBe(`${OTHER}/x`);
    expect(headers.Authorization).toBe('Bearer tok-b');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('throws without an explicit baseUrl', async () => {
    await expect(
      request('/x', { auth: false, session: { serverId: 'srv-b', token: 'tok-b' } }),
    ).rejects.toThrow(/explicit session/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws together with auth: true', async () => {
    await expect(
      request('/x', { baseUrl: OTHER, session: { serverId: 'srv-b', token: 'tok-b' } }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
