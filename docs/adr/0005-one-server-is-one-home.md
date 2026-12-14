# 0005 One server is one home: remove the homes table

Date: 2026-12-13
Status: Accepted (confirmed by user 2026-12-13). Partly superseded on 2026-12-14 by [0007 Several owners per home, and the "at least one owner" rule](0007-multiple-owners-and-last-owner-rule.md): the "at most one owner" partial unique index `ux_home_members_single_owner` and the savepoint-and-retry-as-member registration logic are replaced by any number of owners, a household lock row and the last-owner rule. Everything else below still applies.
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md) (product-model change of 2026-12-13)
Supersedes in part: [0003 Home membership model and registration policy](0003-home-membership-and-registration-policy.md). The `homes` table, the `(home_id, user_id)` membership key, `get_home_membership(home_id)` and the "one home per registration" rule are replaced. The registration flag, rate limits and the default home-name rule are kept.

## Context
The requirement now says the app is a product anyone downloads. Each household runs its own server, and there is no central server. Signing in to a server means signing in to that home. The server database must have no `homes` table, and household members belong to the server directly.

What is built (HEAD c4df8b5):
- Migration `0001_initial_auth` creates `users`, `homes`, `home_members(home_id, user_id, role)` and `sessions`.
- Register creates a home named "<first word>'s Home" plus an owner membership, so every user owns a separate home. Login, register and `/me` return that home, and `GET /api/v1/homes/{home_id}` exists as the reference for home-scoped routes.
- The user's real database (`data/smart_home.db`) has one account, which must survive.

Options for where the household role lives:
1. A `role` column on `users`.
2. Keep a `home_members` table, but key it by `user_id` only (no `home_id`).

Options for the home's display name and the server's identity:
1. Settings in environment variables.
2. A one-row `server_settings` table.
3. Derive the name from the owner's name every time.

## Decision
- **One server is one home.** The `homes` table is dropped. Nothing on the server has a `home_id`.
- **Membership:** keep a `home_members` table without `home_id`: `home_members(user_id PK, FK users ON DELETE CASCADE, role CHECK IN ('owner','member'), created_at)`. The user asked for members to be "configurable directly". A separate row lets the owner later remove someone's access (delete the row) without deleting their account, and it gives later per-member settings (approval, notification choices) a home without widening `users`.
  - A partial unique index allows at most one `owner` (`role = 'owner'`). SQLite and PostgreSQL both support partial indexes.
  - The first user to register becomes `owner`. Everyone after that becomes `member`.
  - Access rule that replaces `get_home_membership(home_id)`: every protected endpoint needs a valid session **and** a `home_members` row for its user. A user with no row is treated exactly like a bad token (401). Owner-only actions will use a `require_owner` dependency when the first one is added.
- **Server identity and home name:** a one-row `server_settings(id = 1, server_id, home_name, created_at, updated_at)` table.
  - `server_id` is a random UUID that identifies this installation. The app uses it to recognise a server across address changes, and a later license check can bind a license to it. On an upgraded database it reuses the owner's old home id, so the value carries over.
  - `home_name` is set from the first owner's name ("Priya's Home", ADR 0003 rule) when the owner registers. Renaming is a later feature.
  - Environment variables were rejected for the name (it is data the owner will edit in the app later). Deriving it each time was rejected because a rename would then be impossible.
- **Migration 0002** moves the data: the earliest owner keeps `owner`, every other user becomes `member`, the owner's home name and id move into `server_settings`, and the downgrade rebuilds one home that holds every member.

## Consequences
- Simpler queries and routes: no `home_id` in paths, no per-home 404 checks. Later camera and sensor endpoints only need "signed in and a member".
- Isolation between households now comes from separate servers, not from rows. A stranger who registers on a server joins **that** home as a member. In stage 1 there is nothing to see, but before cameras are added the registration policy must be revisited (design Q17). The first person to register on a fresh server becomes the owner, so the owner should register before the tunnel is switched on.
- The upgrade is lossy only for development databases with several owners: their separate homes collapse into one. The real database has one account and is unaffected. Back up the file before upgrading.
- API responses change (breaking): `HomeOut` loses the home id and gains `server_id`; `/me` returns one `home` instead of a `homes` list; `GET /api/v1/homes/{home_id}` is removed. The app and server ship together, so there are no other clients to keep working.
- Nothing blocks a later license check: it can read `server_id`, add fields to `GET /api/v1/server-info`, and call the vendor server from the backend.
- Scale-up path: a hosted multi-home service would bring `home_id` back (the ADR 0003 model) with PostgreSQL and per-tenant isolation tests. That is a different product and needs its own ADR.
