// Mirrors smart-home-api app/schemas/*.py. Keep in sync with the backend.

export type HomeRole = 'owner' | 'member';

export interface UserOut {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  created_at: string;
}

export interface HomeOut {
  id: string;
  name: string;
  role: HomeRole;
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
  homes: HomeOut[];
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
