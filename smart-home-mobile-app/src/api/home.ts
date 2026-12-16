import { request } from './client';
import type { HomeOut, HomeUpdateIn } from './types';

/** Rename the home. Owners only (403 `forbidden` for anyone else). */
export function renameHome(name: string): Promise<HomeOut> {
  const body: HomeUpdateIn = { name };
  return request<HomeOut>('/api/v1/home', { method: 'PATCH', body });
}
