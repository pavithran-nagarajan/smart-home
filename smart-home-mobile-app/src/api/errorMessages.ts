import { ApiError, NetworkError } from './errors';

export const NETWORK_MESSAGE = "Can't reach your home server. Check your connection.";
export const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/**
 * User-facing text for errors every form handles the same way.
 * Returns undefined for errors the caller must handle itself.
 */
export function commonErrorMessage(error: unknown): string | undefined {
  if (error instanceof NetworkError) return NETWORK_MESSAGE;
  if (error instanceof ApiError) {
    if (error.status === 429) return error.message;
    if (error.status >= 500) return GENERIC_MESSAGE;
  }
  return undefined;
}
