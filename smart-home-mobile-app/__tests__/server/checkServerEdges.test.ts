import { checkServer, ServerCheckError } from '../../src/server/checkServer';
import { E6, E7, E8 } from '../../src/server/messages';
import { useAuthStore } from '../../src/store/authStore';
import { apiResponse, seedSignedIn } from '../testUtils';

const ID = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const GOOD = { product: 'smart-home-server', api_version: 1, server_id: ID };
const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

async function failure(input = '192.168.1.20:8000'): Promise<string> {
  const err = await checkServer(input).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ServerCheckError);
  return (err as ServerCheckError).message;
}

describe('checkServer: request', () => {
  it('keeps a reverse-proxy path prefix in the URL', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, GOOD));
    await checkServer('https://home.example.com:443/smarthome/');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://home.example.com/smarthome/api/v1/server-info',
    );
  });

  it('never sends Authorization, even when the user is signed in to that same server', async () => {
    seedSignedIn('secret-token');
    expect(useAuthStore.getState().token).toBe('secret-token');
    fetchMock.mockResolvedValue(apiResponse(200, GOOD));
    await checkServer('https://api.test.example'); // the active server's own address
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('authorization');
    expect(JSON.stringify(init)).not.toContain('secret-token');
    expect(init.body).toBeUndefined();
  });

  it('makes exactly one request and no follow-up calls', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, GOOD));
    await checkServer('10.0.0.5');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('checkServer: answers that are not a Smart Home server (E7)', () => {
  it.each([
    ['204 no content', apiResponse(204)],
    ['301', apiResponse(301)],
    ['401', apiResponse(401, { error: { code: 'not_authenticated', message: 'x' } })],
    ['429', apiResponse(429, undefined, { 'Retry-After': '60' })],
    ['503', apiResponse(503)],
    ['an array', apiResponse(200, [GOOD])],
    ['a string', apiResponse(200, 'smart-home-server')],
    ['a number', apiResponse(200, 1)],
    ['product with other case', apiResponse(200, { ...GOOD, product: 'Smart-Home-Server' })],
    ['product with a space', apiResponse(200, { ...GOOD, product: 'smart-home-server ' })],
    ['product as a number', apiResponse(200, { ...GOOD, product: 1 })],
    ['api_version missing', apiResponse(200, { product: GOOD.product, server_id: ID })],
    ['api_version null', apiResponse(200, { ...GOOD, api_version: null })],
    ['api_version fractional', apiResponse(200, { ...GOOD, api_version: 1.5 })],
    ['api_version NaN-like string', apiResponse(200, { ...GOOD, api_version: 'one' })],
    ['server_id with braces', apiResponse(200, { ...GOOD, server_id: `{${ID}}` })],
    ['server_id with a trailing space', apiResponse(200, { ...GOOD, server_id: `${ID} ` })],
    ['server_id without dashes', apiResponse(200, { ...GOOD, server_id: ID.replaceAll('-', '') })],
    ['server_id empty', apiResponse(200, { ...GOOD, server_id: '' })],
    ['server_id number', apiResponse(200, { ...GOOD, server_id: 5 })],
  ])('%s', async (_name, response) => {
    fetchMock.mockResolvedValue(response);
    expect(await failure()).toBe(E7);
  });
});

describe('checkServer: versions (E8)', () => {
  it.each([0, -1, 2, 3, 99, 2 ** 31])('api_version %s is not supported', async (v) => {
    fetchMock.mockResolvedValue(apiResponse(200, { ...GOOD, api_version: v }));
    expect(await failure()).toBe(E8);
  });

  it('api_version 1 passes even with unknown extra fields of any type', async () => {
    fetchMock.mockResolvedValue(
      apiResponse(200, { ...GOOD, license: { state: 'x' }, flags: [1, 2], n: null }),
    );
    await expect(checkServer('10.0.0.5')).resolves.toEqual({
      serverId: ID,
      baseUrl: 'http://10.0.0.5',
    });
  });
});

describe('checkServer: messages never echo raw text (E6)', () => {
  it.each([
    ['an Error with details', new Error('connect ECONNREFUSED 10.0.0.5:8000 token=abc')],
    ['a TypeError', new TypeError('Network request failed')],
    ['a string', 'boom'],
    ['an undefined rejection', undefined],
    [
      'a certificate failure',
      new Error('SSLHandshakeException: Trust anchor for certification path not found'),
    ],
  ])('a rejected fetch with %s gives exactly E6', async (_n, reason) => {
    fetchMock.mockRejectedValue(reason);
    const message = await failure();
    expect(message).toBe(E6);
    expect(message).not.toMatch(/ECONN|token|SSL|boom/);
  });

  it('an address error never contains the typed text', async () => {
    const typed = 'user:p4ssw0rd@192.168.1.20';
    const message = await failure(typed);
    expect(message).not.toContain('p4ssw0rd');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the thrown value is a ServerCheckError with a stable name', async () => {
    fetchMock.mockRejectedValue(new Error('x'));
    const err = await checkServer('10.0.0.5').catch((e: unknown) => e);
    expect(err).toMatchObject({ name: 'ServerCheckError', message: E6 });
  });
});

describe('checkServer: server id handling', () => {
  it('lower-cases an upper-case id so a saved id always compares equal', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { ...GOOD, server_id: ID.toUpperCase() }));
    await expect(checkServer('10.0.0.5')).resolves.toMatchObject({ serverId: ID });
  });

  it('accepts a UUID of any version a server might generate', async () => {
    for (const id of [
      '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b', // v7
      '6ba7b810-9dad-11d1-80b4-00c04fd430c8', // v1
      '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', // v4
    ]) {
      fetchMock.mockResolvedValue(apiResponse(200, { ...GOOD, server_id: id }));
      await expect(checkServer('10.0.0.5')).resolves.toMatchObject({ serverId: id });
    }
  });
});
