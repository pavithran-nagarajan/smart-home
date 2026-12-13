import { useQuery } from '@tanstack/react-query';

import { request } from './client';
import type { MeOut } from './types';

export const ME_QUERY_KEY = ['me'] as const;

export function getMe(): Promise<MeOut> {
  return request<MeOut>('/api/v1/me');
}

export function useMe() {
  return useQuery({ queryKey: ME_QUERY_KEY, queryFn: getMe });
}
