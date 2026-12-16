import { ApiError, NetworkError, NoServerError } from './errors';
import type { ErrorResponse } from './types';

export { ApiError, NetworkError, NoServerError } from './errors';

export const DEFAULT_TIMEOUT_MS = 10_000;

export interface ActiveServer {
  id: string;
  baseUrl: string;
}

export interface ClientSession {
  serverId: string;
  token: string;
}

export interface ClientHooks {
  getActiveServer: () => ActiveServer | null;
  getSession: () => ClientSession | null;
  /** Called after a 401 on a request that carried `session`'s token (which may be old by now). */
  onUnauthorized: (session: ClientSession) => void;
}

let hooks: ClientHooks = {
  getActiveServer: () => null,
  getSession: () => null,
  onUnauthorized: () => undefined,
};

/** Wired up by the stores, so the client does not import them (no cycle). */
export function setClientHooks(next: ClientHooks): void {
  hooks = next;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /**
   * Send the bearer token (only to the server that issued it) and sign out on 401. Default true.
   * Pass `auth: false` for calls that must never carry a token.
   */
  auth?: boolean;
  /** Explicit server address, for the server check only. Requires `auth: false`. */
  baseUrl?: string;
  /**
   * A token for a server that is not the active one (the sign-in probe, and revoking a removed
   * server). Requires an explicit `baseUrl` and `auth: false`. It never signs the user out.
   */
  session?: { serverId: string; token: string };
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
  if (options.baseUrl !== undefined && auth) {
    throw new Error('An explicit baseUrl is only allowed together with auth: false.');
  }
  if (options.session !== undefined && (options.baseUrl === undefined || auth)) {
    throw new Error(
      'An explicit session is only allowed with an explicit baseUrl and auth: false.',
    );
  }
  const activeServer = hooks.getActiveServer();
  const baseUrl = options.baseUrl ?? activeServer?.baseUrl;
  if (baseUrl === undefined) throw new NoServerError();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // The token goes only to the server that issued it.
  let carriedSession: ClientSession | null = null;
  if (options.session !== undefined) {
    headers.Authorization = `Bearer ${options.session.token}`;
  } else if (auth) {
    const session = hooks.getSession();
    if (session && activeServer && session.serverId === activeServer.id) {
      headers.Authorization = `Bearer ${session.token}`;
      carriedSession = { serverId: session.serverId, token: session.token };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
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
  if (carriedSession && response.status === 401) {
    // The caller still gets the error.
    hooks.onUnauthorized(carriedSession);
  }
  throw error;
}
