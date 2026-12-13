type ConfigModule = typeof import('../src/config');
const globals = globalThis as unknown as { __DEV__: boolean };

/** Import src/config fresh with the given env value and __DEV__ flag. */
function loadConfig(url: string | undefined, isDev: boolean): ConfigModule {
  const prevDev = globals.__DEV__;
  const prevEnv = process.env.EXPO_PUBLIC_API_BASE_URL;
  globals.__DEV__ = isDev;
  if (url === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
  else process.env.EXPO_PUBLIC_API_BASE_URL = url;
  try {
    let mod: ConfigModule | undefined;
    jest.isolateModules(() => {
      mod = jest.requireActual<ConfigModule>('../src/config');
    });
    return mod as ConfigModule;
  } finally {
    globals.__DEV__ = prevDev;
    if (prevEnv === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = prevEnv;
  }
}

describe('parseApiBaseUrl', () => {
  const { parseApiBaseUrl } = loadConfig('https://valid.example.com', false);

  it('rejects a missing value', () => {
    expect(() => parseApiBaseUrl(undefined, true)).toThrow(/not set/);
    expect(() => parseApiBaseUrl('', false)).toThrow(/not set/);
    expect(() => parseApiBaseUrl('   ', false)).toThrow(/not set/);
  });

  it('rejects a malformed URL', () => {
    expect(() => parseApiBaseUrl('not a url', true)).toThrow(/valid URL/);
  });

  it('rejects other schemes', () => {
    expect(() => parseApiBaseUrl('ftp://example.com', true)).toThrow(/http/);
  });

  it('accepts https in production and strips trailing slashes', () => {
    expect(parseApiBaseUrl('https://home.tail1234.ts.net/', false)).toBe(
      'https://home.tail1234.ts.net',
    );
  });

  it('rejects http in production', () => {
    expect(() => parseApiBaseUrl('http://192.168.1.10:8000', false)).toThrow(/https/);
  });

  it('allows http in development', () => {
    expect(parseApiBaseUrl('http://192.168.1.10:8000', true)).toBe('http://192.168.1.10:8000');
  });
});

describe('apiBaseUrl export', () => {
  it('throws at import when the env var is missing', () => {
    expect(() => loadConfig(undefined, true)).toThrow(/not set/);
  });

  it('throws at import for http in a production build', () => {
    expect(() => loadConfig('http://192.168.1.10:8000', false)).toThrow(/https/);
  });

  it('exports the validated URL in development with http', () => {
    expect(loadConfig('http://192.168.1.10:8000', true).apiBaseUrl).toBe(
      'http://192.168.1.10:8000',
    );
  });

  it('exports the validated URL in production with https', () => {
    expect(loadConfig('https://home.example.ts.net', false).apiBaseUrl).toBe(
      'https://home.example.ts.net',
    );
  });
});
