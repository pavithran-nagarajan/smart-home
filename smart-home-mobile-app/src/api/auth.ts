import { request } from './client';
import type { AuthOut, LoginIn, RegisterIn } from './types';

export function register(input: RegisterIn): Promise<AuthOut> {
  return request<AuthOut>('/api/v1/auth/register', { method: 'POST', body: input, auth: false });
}

export function login(input: LoginIn): Promise<AuthOut> {
  return request<AuthOut>('/api/v1/auth/login', { method: 'POST', body: input, auth: false });
}

/** Revokes the session server-side. Callers should ignore failures (design section 8). */
export function logout(): Promise<void> {
  return request<void>('/api/v1/auth/logout', { method: 'POST', timeoutMs: 5_000 });
}
