# 0003 Home membership model and registration policy

Date: 2026-12-12
Status: Accepted. Partly superseded on 2026-12-13 by [0005 One server is one home](0005-one-server-is-one-home.md): the `homes` table, the `(home_id, user_id)` key, `get_home_membership(home_id)` and "each registration creates its own home" no longer apply. The registration flag, the rate limits and the default home-name rule still apply. Partly superseded again on 2026-12-14 by [0008 Registration switch stored on the server](0008-registration-switch-stored-on-server.md): owners now turn registration on and off in the app (stored in `server_settings.registration_open`), and `REGISTRATION_ENABLED=false` becomes a lock that keeps it closed. The text below is kept as it was decided.
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md)

## Context
The dashboard shows "the home's name". Every later feature (cameras, sensors, alerts) belongs to a home, and every endpoint must check that the caller owns that home. Multiple homes per user are out of scope for 001. The registration form has no home-name field.

The API is reachable remotely through a tunnel. With fully open registration, anyone who can reach the URL could create an account. Because each account gets its own empty home, that person could not see this household's cameras, but it still adds attack surface.

## Decision
- Tables:
  - `homes(id, name, ...)`
  - `home_members(home_id, user_id, role)` with primary key `(home_id, user_id)` and `role` in `owner` or `member`.
- In stage 001, registration creates exactly one home for the new user and makes them its `owner`, all in one transaction. The home name defaults to `"<first word of name>'s Home"`, for example "Priya's Home", cut to 100 characters.
- All home-scoped access goes through one FastAPI dependency, `get_home_membership(home_id)`. It returns 404 (not 403) when the caller is not a member, so other homes' IDs are not revealed.
- Registration is open by default and can be turned off with `REGISTRATION_ENABLED=false` (confirmed by the user on 2026-12-13; it does not close automatically after the first user, so other household members can still register). When it is off, `POST /auth/register` returns 403 `registration_disabled`. Recommended deployment: register the household accounts, then set the flag to false. It also helps to expose the API only on the tailnet (Tailscale) rather than a public Cloudflare hostname.
- Auth endpoints are rate-limited (see the design).

## Consequences
- Adding family members or multiple homes later needs no schema change, only new endpoints.
- A join table costs very little, even though 001 only ever writes one row per user.
- The default home name is a guess. Renaming a home is a later feature.
- Scale-up path: a multi-tenant hosted version would need PostgreSQL, invite-only registration and per-tenant isolation tests. Flag it before going there.
