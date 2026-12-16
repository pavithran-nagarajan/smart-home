import { request } from './client';
import type { DeleteAccountIn, MeOut, UpdateMeIn } from './types';

/**
 * Delete the signed-in user's own account (design 002, 5.6). The session is gone afterwards,
 * so callers must not call logout; they sign out locally instead.
 */
export function deleteMyAccount(password: string): Promise<void> {
  const body: DeleteAccountIn = { password };
  return request<void>('/api/v1/me/delete', { method: 'POST', body });
}

/** Edit my name, email and phone (only the changed fields). An email change needs the password. */
export function updateMe(body: UpdateMeIn): Promise<MeOut> {
  return request<MeOut>('/api/v1/me', { method: 'PATCH', body });
}
