import { useQuery } from '@tanstack/react-query';

import { useMe } from './me';
import { request } from './client';
import type { HomeRole, MemberOut, MemberRoleIn, MembersOut } from './types';

export const MEMBERS_QUERY_KEY = ['members'] as const;

export function getMembers(): Promise<MembersOut> {
  return request<MembersOut>('/api/v1/members');
}

export function changeRole(userId: string, role: HomeRole): Promise<MemberOut> {
  const body: MemberRoleIn = { role };
  return request<MemberOut>(`/api/v1/members/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body,
  });
}

export function deleteMember(userId: string): Promise<void> {
  return request<void>(`/api/v1/members/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

/** The member list. Fresh on every mount; only asked for by owners (the server refuses members). */
export function useMembers() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: MEMBERS_QUERY_KEY,
    queryFn: getMembers,
    staleTime: 0,
    refetchOnMount: 'always',
    enabled: me?.home.role === 'owner',
  });
}
