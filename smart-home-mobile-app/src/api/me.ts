import { useQuery } from '@tanstack/react-query';

import { useServerStore } from '../store/serverStore';
import { request } from './client';
import type { MeOut } from './types';

export const ME_QUERY_KEY = ['me'] as const;

export function getMe(): Promise<MeOut> {
  return request<MeOut>('/api/v1/me');
}

/** Fetch /me and cache the home name on the saved server entry (design 8.3). */
export async function fetchMeAndCacheHomeName(): Promise<MeOut> {
  const serverId = useServerStore.getState().activeServerId;
  const me = await getMe();
  if (serverId) void useServerStore.getState().setHomeName(serverId, me.home.name);
  return me;
}

export function useMe() {
  return useQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMeAndCacheHomeName });
}
