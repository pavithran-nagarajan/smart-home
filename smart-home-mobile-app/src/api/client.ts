import { apiBaseUrl } from '../config';
import { ApiError, NetworkError } from './errors';
import type { ErrorResponse } from './types';

export { ApiError, NetworkError } from './errors';

export const DEFAULT_TIMEOUT_MS = 10_000;

export interface AuthHooks {
  getToken: () => string | null;
  /** Called after any 401 on an authenticated request. */
  onUnauthorized: () => void;
}

let authHooks: AuthHooks = { getToken: () => null, onUnauthorized: () => undefined };

/** Wired up by the auth store, so the client does not import the store (no cycle). */
export function setAuthHooks(hooks: AuthHooks): void {
  authHooks = hooks;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  /** Send the bearer token and sign out on 401. Default true. */
  auth?: boolean;
  timeoutMs?: number;
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== 'object' || value === null) return false;
  const error = (value as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; message?: unknown };
  return typeof e.code === 'string' && typeof e.message === 'string';
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function toApiError(response: Response, payload: unknown): ApiError {
  const retryHeader = response.headers.get('Retry-After');
  const retry = retryHeader === null ? NaN : Number(retryHeader);
  const retryAfter = Number.isFinite(retry) ? retry : undefined;
  if (isErrorResponse(payload)) {
    const { code, message, fields } = payload.error;
    return new ApiError(response.status, code, message, fields, retryAfter);
  }
  return new ApiError(
    response.status,
    'unknown_error',
    'Something went wrong.',
    undefined,
    retryAfter,
  );
}

/**
 * Typed JSON fetch wrapper. Throws ApiError (server answered with an error)
 * or NetworkError (unreachable or timed out). Resolves with undefined on 204.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = authHooks.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (response.ok) {
    if (response.status === 204) return undefined as T;
    return (await readJson(response)) as T;
  }

  const error = toApiError(response, await readJson(response));
  if (auth && response.status === 401) {
    // The caller still gets the error.
    authHooks.onUnauthorized();
  }
  throw error;
}
