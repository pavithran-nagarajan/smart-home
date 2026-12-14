import type { ReactElement } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';

import { queryClient as appQueryClient } from '../src/api/queryClient';
import { useAuthStore } from '../src/store/authStore';
import { useServerStore } from '../src/store/serverStore';

/** Render with the providers the real app has. Uses the app's query client (the store clears it). */
export function renderWithProviders(ui: ReactElement, client: QueryClient = appQueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <NavigationContainer>{ui}</NavigationContainer>
    </QueryClientProvider>,
  );
}

export function apiResponse(status: number, body?: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  };
}

export const TEST_SERVER_ID = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
export const TEST_BASE_URL = 'https://api.test.example';

/** Make `baseUrl` the active server (in memory only; no keychain involved). */
export function seedActiveServer(
  baseUrl: string = TEST_BASE_URL,
  id: string = TEST_SERVER_ID,
  homeName: string | null = null,
) {
  const now = '2026-12-13T10:00:00Z';
  useServerStore.setState({
    status: 'ready',
    servers: [{ id, baseUrl, homeName, addedAt: now, lastUsedAt: now }],
    activeServerId: id,
  });
}

/** Seed an active server and a signed-in session for it. */
export function seedSignedIn(token = 'tok-1') {
  seedActiveServer();
  useAuthStore.setState({ status: 'signedIn', token, tokenServerId: TEST_SERVER_ID });
}

/**
 * Route the Register screen's public status call (GET /auth/registration) to its own answer, so
 * tests that script the register call with `fetchMock` are not disturbed by it.
 */
export function installFetch(
  fetchMock: jest.Mock,
  status: () => unknown = () => apiResponse(200, { open: true }),
) {
  globalThis.fetch = ((url: string, init?: RequestInit) =>
    url.endsWith('/api/v1/auth/registration')
      ? Promise.resolve(status())
      : fetchMock(url, init)) as unknown as typeof fetch;
}
