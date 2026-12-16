import { ApiError } from './errors';
import { request } from './client';
import type { MeOut } from './types';

export type ProbeResult = { kind: 'ok'; me: MeOut } | { kind: 'ended' } | { kind: 'unknown' };

/**
 * Ask a server whether a stored sign-in still works (GET /me with that server's token). Only
 * call this right after the address answered server-info with `serverId` (ADR 0012).
 * 401 means the sign-in has ended; any other failure is "unknown" (Home opens offline).
 */
export async function probeSession(
  baseUrl: string,
  serverId: string,
  token: string,
): Promise<ProbeResult> {
  try {
    const me = await request<MeOut>('/api/v1/me', {
      baseUrl,
      auth: false,
      session: { serverId, token },
      timeoutMs: 10_000,
    });
    return { kind: 'ok', me };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return { kind: 'ended' };
    return { kind: 'unknown' };
  }
}

/** Revoke a session on a server that is not the active one. Never throws. */
export async function revokeSession(
  baseUrl: string,
  serverId: string,
  token: string,
): Promise<void> {
  try {
    await request<void>('/api/v1/auth/logout', {
      method: 'POST',
      baseUrl,
      auth: false,
      session: { serverId, token },
      timeoutMs: 5_000,
    });
  } catch {
    // Best effort: the token is deleted locally either way.
  }
}
