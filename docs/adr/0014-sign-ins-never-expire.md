# 0014 Sign-ins never expire; a session ends only when it is revoked or its account goes

Date: 2026-12-17
Status: Proposed
Requirement: [004 Fingerprint unlock and lasting sign-in](../requirements/004-fingerprint-unlock-and-lasting-sign-in.md) (item 1)
Design: [004 Fingerprint unlock and lasting sign-in](../design/004-fingerprint-unlock-and-lasting-sign-in.md)
Amends: [0001 Opaque server-side session tokens](0001-opaque-server-side-session-tokens.md) (its "Sliding expiry" bullet). Affects the consequences in [0012](0012-one-sign-in-per-saved-server.md).

## Context
ADR 0001 gave every session a 30-day idle lifetime and a 180-day absolute cap (`SESSION_IDLE_DAYS`,
`SESSION_MAX_DAYS`). Requirement 004 asks that a sign-in made on a phone stays valid until the user logs out,
removes the server, deletes their account, or an owner deletes it: no time limit and no idle limit, and existing
sign-ins stop expiring too.

Facts from the code (Alembic head `0003_multiple_owners`):
- `sessions.expires_at` is `UTCDateTime NOT NULL`; `last_used_at` is NOT NULL and rewritten at most once per
  `SESSION_TOUCH_INTERVAL_MINUTES` (60).
- `auth_service.resolve_session` rejects `expires_at <= now` and `created_at + SESSION_MAX_DAYS <= now`, and slides
  `expires_at` on the throttled touch. `new_session` sets `expires_at = now + SESSION_IDLE_DAYS`.
- `AuthOut.expires_at` is returned on register and login; the app's type has it but no code reads it.
- Sessions of a deleted user are removed by `ON DELETE CASCADE`; `revoked_at` is set by logout and by Remove server.

Options:
1. **Make `expires_at` nullable; NULL means "does not expire".** New sessions get NULL; still-valid existing rows are
   set to NULL by a migration; the code keeps a one-line "a non-NULL `expires_at` in the past is rejected" rule.
2. Drop the column. Same SQLite table rebuild as option 1, `AuthOut.expires_at` disappears (an API shape change), and
   the downgrade has to recreate and fill the column anyway.
3. Keep NOT NULL and write a far-future date (for example year 9999). No migration of the type, but it is a magic
   value, every reader must know it, and a later "expire after N days" option would have to un-magic it.

## Decision
- Option 1. `sessions.expires_at` becomes nullable. NULL = never expires. Migration `0004_sessions_never_expire`:
  - Upgrade: alter the column to nullable (batch mode with an explicit `copy_from` table so SQLite does not rely on
    reflection; a plain `ALTER` on PostgreSQL), then `UPDATE sessions SET expires_at = NULL WHERE revoked_at IS NULL
    AND expires_at > :now`. Sessions that had already expired keep their past date and stay ended: they are not
    brought back to life.
  - Downgrade: `UPDATE sessions SET expires_at = :now + 30 days WHERE expires_at IS NULL`, then alter back to
    NOT NULL. The old code's 180-day cap then ends sessions older than 180 days; this is stated in the migration.
- A session is valid when: the row exists, `revoked_at IS NULL`, `expires_at IS NULL OR expires_at > now`, the user is
  active, and the user has a `home_members` row. Nothing else.
- What still ends a sign-in: Logout (revokes), Remove server in the app (revokes, best effort), deleting your own
  account or an owner deleting it (rows cascade), removing the membership row, `is_active = false`, the app's
  "fingerprints removed" path (requirement 004; revokes best effort), and an administrator deleting rows by hand
  (README "Lost phone" recipe).
- `SESSION_IDLE_DAYS` and `SESSION_MAX_DAYS` are removed from `Settings`, `.env.example` and the README. Old `.env`
  files that still set them keep working, because `Settings` ignores unknown variables (`extra="ignore"`).
- `SESSION_TOUCH_INTERVAL_MINUTES` stays: `last_used_at` is still touched (throttled), so a later "signed-in
  devices" list can show when each phone was last used. The touch no longer changes `expires_at`.
- `AuthOut.expires_at` stays in the response, typed `datetime | null`, and is always `null`. `api_version` stays 1;
  the app's type becomes `string | null`.

## Consequences
- A phone stays signed in for good, as asked. A token copied off a phone works until it is revoked: a lost or
  stolen phone keeps working sign-ins to every saved home until someone revokes them on the server. Mitigations: the fingerprint app lock (ADR 0015), Keystore-encrypted tokens,
  revoke on Logout and Remove, an owner can delete a lost member's account, and the README "Lost phone" recipe
  (delete that user's session rows on the server). A "Sign out all devices" screen is out of scope for 004 and is
  the first thing to build if a household loses a phone; it should come before cameras.
- Logout or Remove while the server cannot be reached now leaves the server session valid **for good** (before: 30
  days). The app still deletes the token, so nobody holds it; the row is dead weight. Listed under Later: a periodic
  purge of revoked rows, and "sign out all devices".
- Rate limits are unchanged (per IP and per email on auth endpoints, per user on actions). Fewer forced logins mean
  fewer password entries over the tunnel.
- The app's 401 handling is unchanged; a 401 now means "revoked or account gone", never "expired". The app's
  "sign-in has ended" message drops the word "expired".
- The `sessions` table grows by one row per login and never shrinks by itself. At household scale (a few logins a
  month) this is negligible for years.
- Scale-up path: if a time limit is ever wanted again (for example a policy for a shared tablet), it is a setting
  that writes a non-NULL `expires_at`; the read rule already honours it.
