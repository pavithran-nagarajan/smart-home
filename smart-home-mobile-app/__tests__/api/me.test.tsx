import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import * as Keychain from 'react-native-keychain';

import { useMe } from '../../src/api/me';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse } from '../testUtils';

const ID = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ME = {
  user: { id: 'u1', name: 'Asha', email: 'a@example.com', phone: null, created_at: 'x' },
  home: { server_id: ID, name: "Asha's Home", role: 'owner' },
};

beforeEach(async () => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
  await useServerStore
    .getState()
    .saveAndActivate({ serverId: ID, baseUrl: 'http://10.0.0.5:8000' });
  globalThis.fetch = jest.fn().mockResolvedValue(apiResponse(200, ME)) as unknown as typeof fetch;
});

describe('useMe', () => {
  it('caches the home name on the saved server after a successful fetch', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = await renderHook(() => useMe(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await waitFor(() => expect(useServerStore.getState().servers[0]?.homeName).toBe("Asha's Home"));
  });
});
