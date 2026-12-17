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
  expires_at: string | null;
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

// ---- user management (design 002) ----

export type MemberAction = 'make_owner' | 'make_member' | 'delete';

export interface MemberOut {
  user_id: string;
  name: string;
  email: string;
  role: HomeRole;
  is_you: boolean;
  /** What the caller may do to this person. The server decides; the app only shows these. */
  actions: MemberAction[];
}

export interface MembersOut {
  members: MemberOut[];
  owner_count: number;
}

export interface MemberRoleIn {
  role: HomeRole;
}

export interface DeleteAccountIn {
  password: string;
}

/** Body of PATCH /api/v1/me. Absent keys stay as they are; `phone: null` removes the phone. */
export interface UpdateMeIn {
  name?: string;
  email?: string;
  phone?: string | null;
  /** Needed (and only read) when the email changes. Never logged. */
  current_password?: string;
}

/** Body of PATCH /api/v1/home. */
export interface HomeUpdateIn {
  name: string;
}

/** `open` is the effective state; `locked` means REGISTRATION_ENABLED=false on the server. */
export interface RegistrationOut {
  open: boolean;
  locked: boolean;
}

export interface RegistrationIn {
  open: boolean;
}

/** Public answer of GET /api/v1/auth/registration. */
export interface RegistrationStatusOut {
  open: boolean;
}
