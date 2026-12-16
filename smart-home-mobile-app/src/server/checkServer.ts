import { z } from 'zod';

import { ApiError, NetworkError } from '../api/errors';
import { getServerInfo } from '../api/server';
import { parseServerAddress } from './address';
import { E6, E7, E8 } from './messages';

export const SUPPORTED_API_VERSIONS: readonly number[] = [1];
export const PRODUCT_MARKER = 'smart-home-server';

/** Extra fields are allowed on purpose (later license fields). */
const serverInfoSchema = z.object({
  product: z.literal(PRODUCT_MARKER),
  api_version: z.number().int(),
  server_id: z.uuid(),
});

/** The message is one of E1 to E8: safe to show to the user as it is. */
export class ServerCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerCheckError';
  }
}

export interface CheckedServer {
  serverId: string;
  baseUrl: string;
}

/** Validates the typed address and asks the server to identify itself (design 8.1 "Check"). */
export async function checkServer(input: string, timeoutMs?: number): Promise<CheckedServer> {
  const parsed = parseServerAddress(input);
  if (!parsed.ok) throw new ServerCheckError(parsed.error);

  let body: unknown;
  try {
    body = await getServerInfo(parsed.baseUrl, timeoutMs);
  } catch (error) {
    if (error instanceof NetworkError) throw new ServerCheckError(E6);
    if (error instanceof ApiError) throw new ServerCheckError(E7);
    throw new ServerCheckError(E6);
  }

  const info = serverInfoSchema.safeParse(body);
  if (!info.success) throw new ServerCheckError(E7);
  if (!SUPPORTED_API_VERSIONS.includes(info.data.api_version)) throw new ServerCheckError(E8);

  return { serverId: info.data.server_id.toLowerCase(), baseUrl: parsed.baseUrl };
}
