import { checkServer, ServerCheckError } from '../../src/server/checkServer';
import { E1, E5, E6, E7, E8 } from '../../src/server/messages';
import { apiResponse } from '../testUtils';

const ID = '5B0C8F7E-0C1E-4C39-9A51-0F3F2B7D4A10';
const GOOD = { product: 'smart-home-server', api_version: 1, server_id: ID };
const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

async function failure(input: string): Promise<string> {
  const err = await checkServer(input).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ServerCheckError);
  return (err as ServerCheckError).message;
}

describe('checkServer', () => {
  it('returns the lower-cased server id and normalised base URL, and sends no Authorization', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, GOOD));
    const out = await checkServer('192.168.1.20:8000/');
    expect(out).toEqual({
      serverId: ID.toLowerCase(),
      baseUrl: 'http://192.168.1.20:8000',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://192.168.1.20:8000/api/v1/server-info');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('accepts extra fields', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { ...GOOD, license: { state: 'ok' } }));
    await expect(checkServer('home.example.com')).resolves.toMatchObject({
      baseUrl: 'https://home.example.com',
    });
  });

  it('address errors come first and send nothing', async () => {
    expect(await failure('')).toBe(E1);
    expect(await failure('http://example.com')).toBe(E5);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a network error gives E6', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    expect(await failure('192.168.1.20:8000')).toBe(E6);
  });

  it('a timeout gives E6', async () => {
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
      const result = checkServer('192.168.1.20:8000').catch((e: unknown) => e);
      await jest.advanceTimersByTimeAsync(10_001);
      const err = (await result) as ServerCheckError;
      expect(err.message).toBe(E6);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['404 without body', apiResponse(404)],
    [
      '404 with an error body',
      apiResponse(404, { error: { code: 'not_found', message: 'Not found.' } }),
    ],
    ['500', apiResponse(500)],
    ['an HTML page (not JSON)', apiResponse(200)],
    ['the wrong product', apiResponse(200, { ...GOOD, product: 'something-else' })],
    ['a missing product', apiResponse(200, { api_version: 1, server_id: ID })],
    ['a missing server_id', apiResponse(200, { product: GOOD.product, api_version: 1 })],
    ['a non-UUID server_id', apiResponse(200, { ...GOOD, server_id: 'not-a-uuid' })],
    ['a non-integer api_version', apiResponse(200, { ...GOOD, api_version: '1' })],
    ['a null body', apiResponse(200, null)],
  ])('%s gives E7', async (_name, response) => {
    fetchMock.mockResolvedValue(response);
    expect(await failure('192.168.1.20:8000')).toBe(E7);
  });

  it('an unsupported api_version gives E8', async () => {
    fetchMock.mockResolvedValue(apiResponse(200, { ...GOOD, api_version: 2 }));
    expect(await failure('192.168.1.20:8000')).toBe(E8);
  });
});
