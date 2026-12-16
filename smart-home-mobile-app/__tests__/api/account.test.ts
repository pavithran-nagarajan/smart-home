import { updateMe } from '../../src/api/account';
import { setClientHooks } from '../../src/api/client';
import { renameHome } from '../../src/api/home';
import { apiResponse } from '../testUtils';

const BASE = 'https://api.test.example';
const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  setClientHooks({
    getActiveServer: () => ({ id: 'srv', baseUrl: BASE }),
    getSession: () => ({ serverId: 'srv', token: 'tok' }),
    onUnauthorized: jest.fn(),
  });
});

function sent() {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, init, body: JSON.parse(init.body as string) as unknown };
}

describe('updateMe', () => {
  it('PATCHes /api/v1/me with the body and the bearer token, and returns me', async () => {
    const me = { user: { id: 'u' }, home: { name: 'H' } };
    fetchMock.mockResolvedValue(apiResponse(200, me));
    await expect(updateMe({ name: 'A', phone: null })).resolves.toEqual(me);
    const { url, init, body } = sent();
    expect(url).toBe(`${BASE}/api/v1/me`);
    expect(init.method).toBe('PATCH');
    expect(body).toEqual({ name: 'A', phone: null });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('sends current_password with an email change', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, {}));
    await updateMe({ email: 'a@example.com', current_password: 'pw-pw-pw' });
    expect(sent().body).toEqual({ email: 'a@example.com', current_password: 'pw-pw-pw' });
  });
});

describe('renameHome', () => {
  it('PATCHes /api/v1/home with {name} and returns the home', async () => {
    const home = { server_id: 's', name: 'Rao Family', role: 'owner' };
    fetchMock.mockResolvedValue(apiResponse(200, home));
    await expect(renameHome('Rao Family')).resolves.toEqual(home);
    const { url, init, body } = sent();
    expect(url).toBe(`${BASE}/api/v1/home`);
    expect(init.method).toBe('PATCH');
    expect(body).toEqual({ name: 'Rao Family' });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });
});
