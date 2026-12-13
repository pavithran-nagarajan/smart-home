import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './errors';

/** Retry network errors and 5xx up to 2 times; never retry 4xx. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60 * 1000, retry: shouldRetry },
  },
});
