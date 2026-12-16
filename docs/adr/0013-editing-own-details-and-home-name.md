# 0013 Editing your own details and the home name: partial updates, password for email changes, sessions kept

Date: 2026-12-16
Status: Proposed
Requirement: [002 User management](../requirements/002-user-management.md) (item 8 "Edit my details", added 2026-12-16)
Design: [001/002 update: sign-ins per server and edit my details](../design/001-002-update-sign-ins-and-edit-details.md)
Related: [0001 Opaque session tokens](0001-opaque-server-side-session-tokens.md), [0004 Phone as E.164](0004-phone-stored-as-e164-with-country-allowlist.md), [0007 Several owners and the household lock](0007-multiple-owners-and-last-owner-rule.md)

## Context
Every user may now change their own name, email and phone, and owners may rename the home. The email is the
sign-in identifier, so the requirement asks for the current password before an email change. Choices with
trade-offs:
- Request shape: one endpoint for all three fields, or one per field.
- How a missing field differs from "clear it" (the phone can be cleared).
- What happens to existing sessions when the email changes.
- Whether the duplicate-email answer turns the endpoint into an account-enumeration tool.
- Where the home name is changed, and how a member is refused even when calling the API directly.

## Decision
- **`PATCH /api/v1/me`** changes any subset of `name`, `email`, `phone` in one transaction. A key that is absent
  means "unchanged"; `"phone": null` or `""` means "remove the phone". The app sends only the fields the user
  actually changed, so a stored phone that no longer passes today's rules (old development data, ADR 0004) is never
  re-checked unless the user edits it.
- **Password only for a real email change.** `current_password` is required when the normalised new email differs
  from the stored one; otherwise it is ignored. It is verified with Argon2 before anything else is checked against the
  database, and failures count against the same per-email budget as failed logins (5 per 15 minutes, keyed by the
  current email). A wrong password is 403 `wrong_password`, never 401, so the app does not sign the user out.
- **Uniqueness after the password.** The duplicate-email check (the `uq_users_email` constraint) runs only after the
  password is verified. Learning "this email has an account" therefore needs a valid session **and** the account's
  password, and is rate-limited twice (per user, and per email for wrong passwords).
- **Sessions are kept** when the email changes: the current session and the user's other sessions stay valid.
  Changing the email already needs the password, so whoever can change it could also sign in anyway; revoking the
  other sessions would mostly sign out the same person's other phone. Revisit when password reset by email exists
  (then also notify the old address).
- **`PATCH /api/v1/home`** renames the home (`server_settings.home_name`). Owner only: the auth dependency refuses
  members with 403 `forbidden`, and the write re-reads the caller's role under the household lock (ADR 0007), so an
  owner who stepped down on another phone a moment earlier is refused too.
- No schema change: `users.name`, `users.email`, `users.phone` and `server_settings.home_name` already exist with the
  right types and constraints. Alembic head stays `0003_multiple_owners`.

## Consequences
- One request per save on the Edit details page; the change is all-or-nothing, so "a wrong-length phone, a blank name
  or an email already in use shows a clear error and nothing changes" holds by construction.
- The app keeps its existing session after an email change; there is no token rotation to handle.
- Account enumeration through this endpoint is no easier than guessing a password.
- The home name is server-wide and visible to every member at their next `/me` fetch (no push yet, as in design 002).
- SQLite is enough: both writes are single-row updates. Nothing here needs a second writer or process.
- Scale-up path: none needed; the same SQL runs on PostgreSQL.
