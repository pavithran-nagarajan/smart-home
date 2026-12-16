import { probeSession, revokeSession } from '../../src/api/session';

const BASE = 'https://other.test.example';
const fetchMock = jest.fn();

function response(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  };
}

const ME = {
  user: { id: 'u', name: 'A', email: 'a@example.com', phone: null, created_at: 'x' },
  home: { server_id: 'srv-b', name: 'Home', role: 'owner' },
};

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('probeSession', () => {
  it('maps 200 to ok with the me body, sending that token to that address', async () => {
    fetchMock.mockResolvedValue(response(200, ME));
    await expect(probeSession(BASE, 'srv-b', 'tok-b')).resolves.toEqual({ kind: 'ok', me: ME });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/v1/me`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-b');
  });

  it('maps 401 to ended', async () => {
    fetchMock.mockResolvedValue(
      response(401, { error: { code: 'not_authenticated', message: 'x' } }),
    );
    await expect(probeSession(BASE, 'srv-b', 'tok-b')).resolves.toEqual({ kind: 'ended' });
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Network request failed'))],
    ['a 500', () => Promise.resolve(response(500, { error: { code: 'x', message: 'y' } }))],
    ['a 403', () => Promise.resolve(response(403, { error: { code: 'x', message: 'y' } }))],
    ['a 503', () => Promise.resolve(response(503))],
  ])('maps %s to unknown', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    await expect(probeSession(BASE, 'srv-b', 'tok-b')).resolves.toEqual({ kind: 'unknown' });
  });

  it('maps a timeout (10 s) to unknown', async () => {
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = probeSession(BASE, 'srv-b', 'tok-b');
      await jest.advanceTimersByTimeAsync(10_001);
      await expect(result).resolves.toEqual({ kind: 'unknown' });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('revokeSession', () => {
  it('posts logout with that token', async () => {
    fetchMock.mockResolvedValue(response(204));
    await revokeSession(BASE, 'srv-b', 'tok-b');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/v1/auth/logout`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-b');
  });

  it.each([
    ['a network error', () => Promise.reject(new TypeError('Network request failed'))],
    ['a 401', () => Promise.resolve(response(401, { error: { code: 'x', message: 'y' } }))],
    ['a 500', () => Promise.resolve(response(500))],
  ])('never throws on %s', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    await expect(revokeSession(BASE, 'srv-b', 'tok-b')).resolves.toBeUndefined();
  });

  it('gives up after 5 s', async () => {
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      let done = false;
      const result = revokeSession(BASE, 'srv-b', 'tok-b').then(() => (done = true));
      await jest.advanceTimersByTimeAsync(4_900);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(200);
      await result;
      expect(done).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
