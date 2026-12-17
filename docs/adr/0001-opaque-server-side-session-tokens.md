# 0001 Opaque server-side session tokens instead of JWT

Date: 2026-12-12
Status: Accepted. Amended 2026-12-17 by [0014 Sign-ins never expire](0014-sign-ins-never-expire.md): the "Sliding expiry" bullet below no longer applies; sessions have no time limit and `expires_at` is NULL.
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md)

## Context
Requirement 001 needs:
- The user stays signed in after the app is closed and reopened.
- After logout, "the old token no longer works".

JWT access tokens are stateless, so a logged-out JWT still works until it expires. To make it stop working you need a denylist or a refresh-token table, which means a DB lookup anyway. With JWT you also have to manage a signing key, rotate it, and pick algorithms. The system is one API process on one home machine, so a DB lookup per request costs almost nothing.

## Decision
- On login or register, the API creates a random opaque bearer token: `secrets.token_urlsafe(32)`, which is 256 bits.
- Only the SHA-256 hex digest of the token is stored, in `sessions.token_hash`. The plain token is returned to the client once and never stored or logged on the server.
- Every authenticated request hashes the presented token and looks it up. The session is valid only if `revoked_at IS NULL`, `expires_at > now` and the user is active.
- Sliding expiry: each session has a 30-day idle lifetime (`SESSION_IDLE_DAYS`, default 30) and a 180-day absolute cap (`SESSION_MAX_DAYS`, default 180). `last_used_at` and `expires_at` are rewritten at most once per hour per session (`SESSION_TOUCH_INTERVAL_MINUTES`, default 60) to keep SQLite writes low.
- Logout sets `revoked_at` on the current session.
- There is one token type and no refresh token. The mobile app keeps the token in the OS keystore.
- Passwords are hashed with Argon2id through `pwdlib[argon2]`, which is what the FastAPI docs currently recommend, using library defaults.

## Consequences
- Logout and "revoke all sessions" work instantly and are easy to test.
- There is no signing secret to leak or rotate.
- Every authenticated request does one indexed read. This is fine for one household.
- The same token will authenticate the WebSocket hub later (sent in the first message or the `Sec-WebSocket-Protocol` header, decided in that stage). Signed stream URLs for MediaMTX will use a separate HMAC key and are not covered here.
- Scale-up path: move the sessions table to PostgreSQL, or put a Redis cache in front of it, if the API ever runs as more than one instance.
