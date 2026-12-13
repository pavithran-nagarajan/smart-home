// Mirrors smart-home-api app/schemas/*.py. Keep in sync with the backend.

export type HomeRole = 'owner' | 'member';

export interface UserOut {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  created_at: string;
}

/** This server's home with the caller's role (one server is one home, ADR 0005). */
export interface HomeOut {
  server_id: string;
  name: string | null;
  role: HomeRole;
}

/** Answer of GET /api/v1/server-info (no auth). */
export interface ServerInfoOut {
  product: string;
  api_version: number;
  server_id: string;
}

export interface AuthOut {
  access_token: string;
  token_type: 'bearer';
  expires_at: string;
  user: UserOut;
  home: HomeOut;
}

export interface MeOut {
  user: UserOut;
  home: HomeOut;
}

export interface RegisterIn {
  name: string;
  email: string;
  phone?: string | null;
  password: string;
}

export interface LoginIn {
  email: string;
  password: string;
}

export interface ErrorBody {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export interface ErrorResponse {
  error: ErrorBody;
}
