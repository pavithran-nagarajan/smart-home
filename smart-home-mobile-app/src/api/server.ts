import { request } from './client';
import type { ServerInfoOut } from './types';

/**
 * GET {baseUrl}/api/v1/server-info. Sent to an explicit address and never with a token.
 * The body is unvalidated here; checkServer validates it.
 */
export function getServerInfo(baseUrl: string, timeoutMs?: number): Promise<unknown> {
  return request<ServerInfoOut>('/api/v1/server-info', { baseUrl, auth: false, timeoutMs });
}
