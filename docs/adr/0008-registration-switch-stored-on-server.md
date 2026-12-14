# 0008 Registration switch stored on the server, with REGISTRATION_ENABLED as a lock

Date: 2026-12-14
Status: Accepted (confirmed by user 2026-12-15)
Requirement: [002 User management](../requirements/002-user-management.md)
Design: [002 User management](../design/002-user-management.md)
Supersedes in part: [0003 Home membership model and registration policy](0003-home-membership-and-registration-policy.md). The registration flag is no longer only an environment variable. The rate limits and the home-name rule still apply.

## Context
Requirement 002 says:
- Only owners can turn new-account registration on or off from the app.
- The setting is kept when the server restarts.
- When it is off, "Create an account" shows that registration is closed, the server refuses new accounts, and existing users still sign in.

Today (HEAD 8de8b9a) registration is controlled only by the `REGISTRATION_ENABLED` environment variable (ADR 0003, default `true`). The setup guide tells the owner to set it to `false` once the family is registered, so a real server may already run with `false`.

Options for where the switch lives:
1. Keep only the environment variable. The app would have to edit the server's `.env` file and restart it. Rejected: not possible from the API, and it is not what the requirement asks for.
2. A column in the one-row `server_settings` table (ADR 0005). It survives restarts and is written through the API.

Options for how the environment variable relates to the stored switch:
- (a) The environment variable is the **initial default** only. Migration 0003 copies it into the column once, and from then on only the column counts. Risk: the copy runs inside `alembic upgrade`, where the variable may not be set the same way as in the API's environment. Registration could then quietly open on a server whose owner closed it in `.env`. That is a security regression.
- (b) The environment variable is a **lock**. Registration is open only when the variable is `true` **and** the stored switch is on. `false` keeps registration closed whatever the app says, and the app shows the switch as locked.
- (c) The environment variable **overrides** in both directions. Then `true` would make the app switch pointless.

Options for letting the app show "registration is closed" before the user fills in the form:
- Add the state to `GET /api/v1/server-info`. Rejected. That endpoint promises to reveal nothing about the household (design 001, 5.1a). It is also served from memory, not the database.
- A small public `GET /api/v1/auth/registration` returning `{ "open": bool }`. It is rate-limited with the other `/auth` endpoints.
- No pre-check: the user finds out only when they submit the form.

## Decision
- New column `server_settings.registration_open BOOLEAN NOT NULL DEFAULT true` (migration 0003). The default `true` keeps today's behaviour for servers that never touched the variable.
- **Effective rule (b):** `open = settings.registration_enabled AND server_settings.registration_open`.
  - With `REGISTRATION_ENABLED=false`, registration stays closed. The owner's app shows the switch off and disabled, with the reason. `PUT` returns 409 `registration_locked`.
  - A server that already runs with `false` stays closed after the upgrade. Nothing needs copying, and nothing can silently reopen.
- Owner-only `GET` and `PUT /api/v1/server/registration` read and write the switch, and report `locked`.
- Public `GET /api/v1/auth/registration` returns only the effective `{ "open": bool }`. The Register screen calls it when it opens, and shows "Registration is closed on this server" instead of the form. This reveals one bit, which anyone can already learn by posting a registration attempt. It is rate-limited and returns nothing else (no counts, names or lock reason).
- `POST /auth/register` checks the effective rule inside the household lock (ADR 0007), before the email lookup. It keeps the existing 403 `registration_disabled` code, now with the message "Registration is closed on this server."
- The README now recommends leaving `REGISTRATION_ENABLED=true` and using the app's switch. `false` remains the "belt and braces" option for owners who never want accounts created from outside.

## Consequences
- The owner controls registration from the phone, and the choice survives restarts.
- Two sources of truth. This is kept understandable by the strict AND rule and by the app explaining the lock in plain words.
- If a server somehow has no owner (only possible by editing the database by hand) and the switch is off, nobody can reopen it from the app. Recovery is to set the column back with `sqlite3`, as the README documents. A server command for this is listed under Later.
- Migration 0003's downgrade drops the column. If the switch was off, the downgrade logs a warning to set `REGISTRATION_ENABLED=false`, otherwise registration would open on the older code.
- Scale-up path: unchanged on PostgreSQL. A later invite or approval flow would add tables; this switch stays as the "nobody new at all" control.
