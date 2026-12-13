export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Validate the API base URL. Returns it without a trailing slash.
 * `http://` is accepted only when `isDev` is true (LAN IP in a dev build).
 */
export function parseApiBaseUrl(raw: string | undefined, isDev: boolean): string {
  const value = raw?.trim();
  if (!value) {
    throw new ConfigError('EXPO_PUBLIC_API_BASE_URL is not set. Copy .env.example to .env.');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError('EXPO_PUBLIC_API_BASE_URL is not a valid URL.');
  }
  if (url.protocol === 'http:') {
    if (!isDev) {
      throw new ConfigError('EXPO_PUBLIC_API_BASE_URL must use https:// in production builds.');
    }
  } else if (url.protocol !== 'https:') {
    throw new ConfigError('EXPO_PUBLIC_API_BASE_URL must start with http:// or https://.');
  }
  return value.replace(/\/+$/, '');
}

// The literal process.env.EXPO_PUBLIC_* access is required so Expo can inline it.
export const apiBaseUrl: string = parseApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL, __DEV__);
