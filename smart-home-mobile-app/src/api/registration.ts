import { useQuery } from '@tanstack/react-query';

import { useMe } from './me';
import { request } from './client';
import type { RegistrationIn, RegistrationOut, RegistrationStatusOut } from './types';

export const REGISTRATION_QUERY_KEY = ['registration'] as const;
export const REGISTRATION_STATUS_QUERY_KEY = ['registrationStatus'] as const;

/** Owner only: the switch, with `locked` when REGISTRATION_ENABLED=false. */
export function getRegistration(): Promise<RegistrationOut> {
  return request<RegistrationOut>('/api/v1/server/registration');
}

export function setRegistration(open: boolean): Promise<RegistrationOut> {
  const body: RegistrationIn = { open };
  return request<RegistrationOut>('/api/v1/server/registration', { method: 'PUT', body });
}

/** Public (no token): is registration open on this server right now? */
export function getRegistrationStatus(): Promise<RegistrationStatusOut> {
  return request<RegistrationStatusOut>('/api/v1/auth/registration', { auth: false });
}

export function useRegistration() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: REGISTRATION_QUERY_KEY,
    queryFn: getRegistration,
    staleTime: 0,
    enabled: me?.home.role === 'owner',
  });
}

/** Register screen only. One try: an older server (404) or a busy one just shows the form. */
export function useRegistrationStatus() {
  return useQuery({
    queryKey: REGISTRATION_STATUS_QUERY_KEY,
    queryFn: getRegistrationStatus,
    staleTime: 0,
    retry: 0,
  });
}
