# Design 002: User management (members, roles, account deletion, registration switch)

Requirement: [docs/requirements/002-user-management.md](../requirements/002-user-management.md)
Also reads: [001 Registration, login and dashboard](../requirements/001-user-registration.md), [000 Product goals](../requirements/000-product-goals.md), [requirements README (standing decisions)](../requirements/README.md), [design 001](001-user-registration.md) (the conventions, error format, client and navigation this design builds on)
ADRs: [0007 Several owners per home, and the "at least one owner" rule](../adr/0007-multiple-owners-and-last-owner-rule.md) (new), [0008 Registration switch stored on the server](../adr/0008-registration-switch-stored-on-server.md) (new), [0005 One server is one home](../adr/0005-one-server-is-one-home.md) (partly superseded by 0007), [0003 Home membership and registration policy](../adr/0003-home-membership-and-registration-policy.md) (partly superseded by 0008), [0001 Opaque session tokens](../adr/0001-opaque-server-side-session-tokens.md), [0002 SQLite WAL + async SQLAlchemy](../adr/0002-sqlite-wal-async-sqlalchemy.md)
Status: Draft for review. Date: 2026-12-14. Built on HEAD 8de8b9a (design 001 tasks T1 to T38 done).
**Updated 2026-12-16:** requirement item 8 "Edit my details" (own name, email, phone; owners rename the home) is designed in [001-002-update-sign-ins-and-edit-details.md](001-002-update-sign-ins-and-edit-details.md) (ADR 0013). It supersedes "Editing name, email, phone" in 1 (out of scope) and "Read-only" in 8.8.

---

## 1. Goal
Owners manage the people in their home. A home can have several owners, and it always keeps at least one.

The server enforces every rule:
- An owner can make a member an owner, and can step down themselves while another owner remains.
- An owner can delete a member's account.
- Nobody can demote or delete another owner.
- Anyone can delete their own account with their password, except the last owner.
- Only owners can turn registration on or off, and the choice survives restarts.

The app gives:
- Every user an **Account** page (details and "Delete my account").
- Owners a **Members** page (everyone in the home, a "You" marker, only the actions they may take, and the **Registration** switch).
- Plain-word confirmations and refusals.
- A Register screen that says "Registration is closed on this server" before anyone fills in the form.

### Out of scope (from the requirement)
- Invitations, approving new members, per-member camera permissions.
- Editing name, email, phone or password; password reset.
- An audit log.
- No WebSocket or MQTT. Live updates to other phones are under Later.

---

## 2. Decisions and open questions
The requirement's "Notes / decisions" stand, and nothing in the code conflicts with them:
- Rule 4 also covers roles.
- A member can delete their own account.
- The last owner cannot change their own role.

Two notes that change how a criterion reads:
- **"The change shows on both people's apps."** There is no push channel yet (the WebSocket hub is a later stage). The promoted person's app shows the change the next time it fetches `/me`. That happens when the app comes back to the foreground, when the Dashboard regains focus, on pull-to-refresh, or within 5 minutes otherwise. The owner's own app shows it at once. Instant updates are under Later (section 12).
- **"Cannot sign in again."** The deleted account's row is removed (hard delete, ADR 0007), so that account can never sign in. The same person could still create a *new* account with the same email while registration is on. It would join as a member, like any newcomer. See M1.

| # | Question | Decision taken in this design |
| --- | --- | --- |
| M1 | Should a deleted person's email be blocked from registering again? | **Default: no block list.** Hard delete keeps no personal data. The owner controls newcomers with the Registration switch, and the delete confirmation says so when registration is on. A tombstone table (a hash of the email) is possible later. *Needs user confirmation.* |
| M2 | Should an owner type their password to delete *another* person's account? | **Default: no**, a plain-word confirmation only, as the requirement asks. Only "Delete my account" needs the password. Re-entering the password for owner actions is listed under Later. *Needs user confirmation.* |
| M3 | How does `REGISTRATION_ENABLED` relate to the app's switch? | It is a lock: `open = REGISTRATION_ENABLED AND server_settings.registration_open`. `false` keeps registration closed and the app shows the switch locked (ADR 0008). A server already running with `false` stays closed after the upgrade. |
| M4 | Delete the account or only the membership? | Delete the `users` row. `home_members` and `sessions` follow through `ON DELETE CASCADE`, so the person is signed out everywhere at once (ADR 0007). |
| M5 | Self-delete endpoint shape? | `POST /api/v1/me/delete` with `{ "password": ... }`. A JSON body on `DELETE` has no defined meaning in HTTP (RFC 9110) and is sometimes dropped by proxies and HTTP clients. The password must not go in a header or URL either, because those get logged. |
| M6 | Wrong password on self-delete: which status? | 403 `wrong_password`, not 401. A 401 makes the app sign the user out (design 001, 8.3), which would be wrong here. Failures count against the same per-email limit as failed logins (5 per 15 minutes), so a stolen token does not give extra password guesses. |
| M7 | Does the app compute who may do what? | No. `GET /members` returns, for each person, the `actions` the caller may take. The server uses the same rule function to enforce them (ADR 0007). The app only shows the offered actions and explains the two "why not" cases (last owner, other owners). |
| M8 | Optimistic or pessimistic updates? | **Pessimistic** for role changes and deletions. The server may refuse (last owner, a race), the actions are destructive, and the list is tiny. The row shows a spinner, and the list refreshes from the server when the request finishes. The Registration switch moves to the requested position at once, disabled with a spinner, and moves back if the request fails. |
| M9 | Should `server-info` show whether registration is open? | No. It keeps its "reveals nothing" promise. A separate public, rate-limited `GET /api/v1/auth/registration` returns only `{ "open": bool }` (ADR 0008). |
| M10 | Members sort order? | Owners first, then members, each by name (case-insensitive), then by id. The caller's row is marked "You", not moved. |
| M11 | Confirmations: Alert or a custom sheet? | The core `Alert` for yes/no confirmations, like Logout. A small JS-only bottom sheet (`Modal`, no new dependency) only for "Delete my account", because it needs a password field and Android's `Alert` has no text input. |

---

## 3. Architecture changes
```
Android app
   |-- Dashboard: "Members" card (owners) and "Account" card (everyone)
   |-- Members screen: list + actions + Registration switch
   |-- Account screen: details + Delete my account (password sheet)
   |-- Register screen: asks GET /auth/registration first
   v
FastAPI (one process)
   |-- /api/v1/members            GET (owner)          new
   |-- /api/v1/members/{user_id}  PATCH, DELETE (owner) new
   |-- /api/v1/me/delete          POST (any signed-in) new
   |-- /api/v1/server/registration GET, PUT (owner)    new
   |-- /api/v1/auth/registration  GET (public)         new
   |-- /api/v1/auth/register      now checks the stored switch inside the household lock
   v
SQLite (WAL): home_members without the single-owner index;
              server_settings + registration_open + members_version (the lock row)
```
- A single process is still enough. The household lock is in the database (ADR 0007), so it would also hold with a second process or a worker; the in-memory rate limiter would not (design 001, section 9).
- Scale-up: unchanged path to PostgreSQL (same migrations, same lock row).

---

## 4. Backend changes (`smart-home-api/`)

### New and changed files
```
app/
  api/deps.py                 + require_owner (OwnerDep)
  api/v1/__init__.py          + members, registration routers
  api/v1/members.py           new: GET /members, PATCH/DELETE /members/{user_id}
  api/v1/me.py                + POST /me/delete
  api/v1/registration.py      new: GET/PUT /server/registration
  api/v1/auth.py              + GET /auth/registration (public)
  core/config.py              + member_actions_per_minute
  core/errors.py              + OperationalError "database is locked" -> 503 (if not already mapped)
  core/rate_limit.py          + ActionRateLimiter (per user)
  models/home.py              - ux_home_members_single_owner
  models/server_settings.py   + registration_open, members_version
  schemas/member.py           new
  schemas/registration.py     new
  services/member_service.py  new: lock_household, check_action, list/change/delete
  services/auth_service.py    register: lock, stored switch, owner rule; no savepoint retry
  services/server_service.py  + registration_state, set_registration_open
alembic/versions/0003_multiple_owners.py   new
```

### Settings
| Name | Default | Notes |
| --- | --- | --- |
| `REGISTRATION_ENABLED` | `true` | **Changed meaning (ADR 0008).** `false` locks registration closed, whatever the app's switch says. `true` lets the owners' switch decide. |
| `MEMBER_ACTIONS_PER_MINUTE` | `30` | New. Per signed-in user, across `PATCH`/`DELETE /members/{id}`, `PUT /server/registration` and `POST /me/delete`. |

Failed password checks on `POST /me/delete` reuse `LOGIN_FAILS_PER_EMAIL` (5 per 15 minutes per email), shared with login.

---

## 5. API

### Common rules (unchanged from design 001, repeated where they matter)
- Bearer auth. Any rejected token, including one whose user was deleted, gets 401 `not_authenticated` "Please sign in again." The app signs out on it.
- Uniform error body `{ "error": { "code", "message", "fields?" } }`. Every `message` below is safe to show to the user word for word, and the app shows it.
- **Check order** for every new protected endpoint:
  1. 401 (auth)
  2. 403 `forbidden` (owner-only routes)
  3. 429 (rate limit)
  4. 422 (body or path validation)
  5. the rules (403, 404, 409)
  
  FastAPI resolves dependencies before it raises body validation errors, so a member who sends a bad body still gets 403.
- Owner-only routes use the new `require_owner` dependency, which returns 403 `forbidden` "Only an owner of this home can do this." when the caller's role is `member`. (This replaces design 001's draft wording "Only the home owner can do this.") Write endpoints check the role **again** under the household lock (5.8).

### Shared schemas (new, `app/schemas/member.py`, `app/schemas/registration.py`)
```
MemberAction  = "make_owner" | "make_member" | "delete"
MemberOut     { user_id: uuid, name: str, email: str, role: "owner" | "member",
                is_you: bool, actions: MemberAction[] }
MembersOut    { members: MemberOut[], owner_count: int }
MemberRoleIn  { role: "owner" | "member" }                      extra="forbid"
DeleteAccountIn { password: str (1..128) }                       extra="forbid"
RegistrationOut { open: bool, locked: bool }
RegistrationIn  { open: bool }  (strict bool, extra="forbid")
RegistrationStatusOut { open: bool }
```
- `actions` lists only actions that are allowed **and** would change something. For example `make_owner` is never offered on an owner.
- `phone` is not in `MemberOut`. Owners do not need it to manage members, so it is left out to limit personal data.
- `RegistrationOut.open` is the **effective** state (what a newcomer gets). `locked` is true when `REGISTRATION_ENABLED=false`; then `open` is always false.

### 5.1 Authorization rules (the whole table)
C is the caller, T the target, N the number of owners at decision time (read under the lock).

| Action | C is member | C owner, T = C | C owner, T another member | C owner, T another owner |
| --- | --- | --- | --- | --- |
| `GET /members` | 403 `forbidden` | 200 | 200 | 200 |
| `PATCH` role = owner | 403 `forbidden` | 200, no change | **200, promoted** | 200, no change |
| `PATCH` role = member | 403 `forbidden` | **200 if N >= 2**, else 409 `last_owner` | 200, no change | 403 `cannot_change_owner` |
| `DELETE /members/{id}` | 403 `forbidden` | 403 `use_delete_my_account` | **204, account deleted** | 403 `cannot_delete_owner` |
| `POST /me/delete` | **204** (password) | **204 if N >= 2** (password), else 409 `last_owner` | n/a | n/a |
| `GET`/`PUT /server/registration` | 403 `forbidden` | 200 | n/a | n/a |
| `GET /auth/registration` | 200 (public, no token needed) | 200 | n/a | n/a |

T not found (not a member, or never existed) gives 404 `member_not_found` on `PATCH` and `DELETE`, checked after 403 `forbidden`.

`check_action(caller_id, caller_role, target_id, target_role, action, owner_count) -> AppError | None` in `member_service` encodes the PATCH/DELETE columns exactly. `actions` in `MemberOut` is `[a for a in (make_owner, make_member, delete) if check_action(...) is None and a changes something]`, so the list the app shows and the enforcement cannot drift apart.

### 5.2 Error codes and messages (exact)
| Status | Code | Message |
| --- | --- | --- |
| 403 | `forbidden` | Only an owner of this home can do this. |
| 403 | `cannot_change_owner` | You can't change another owner's role. Only they can step down. |
| 403 | `cannot_delete_owner` | You can't delete another owner's account. |
| 403 | `use_delete_my_account` | To delete your own account, use Delete my account on the Account page. |
| 403 | `wrong_password` | That password is incorrect. |
| 403 | `registration_disabled` | Registration is closed on this server. *(code unchanged; message changed from "Registration is turned off on this home server.")* |
| 404 | `member_not_found` | This person is no longer a member of this home. |
| 409 | `last_owner` (step down) | A home needs at least one owner. Make someone else an owner before you step down. |
| 409 | `last_owner` (self-delete) | A home needs at least one owner. Make someone else an owner before you delete your account. |
| 409 | `registration_locked` | Registration is locked off by the server setting REGISTRATION_ENABLED=false. Change it on the server to use this switch. |
| 429 | `rate_limited` | Too many attempts. Try again in a minute. (existing, with `Retry-After`) |
| 503 | `service_unavailable` | Server is busy, try again. (existing wording; returned when the lock wait passes `busy_timeout`) |

### 5.3 `GET /api/v1/members` (owner)
- `200 MembersOut`. Every `home_members` row joined to `users`, sorted as in M10.
- Example:
  ```json
  { "owner_count": 1,
    "members": [
      { "user_id": "…a1", "name": "Priya Sharma", "email": "priya@example.com", "role": "owner",
        "is_you": true, "actions": [] },
      { "user_id": "…b2", "name": "Ravi Kumar", "email": "ravi@example.com", "role": "member",
        "is_you": false, "actions": ["make_owner", "delete"] } ] }
  ```
- Not rate-limited beyond auth (a read). `Cache-Control: no-store`.
- No pagination. A household is a handful of rows. If a home ever had more than about 200 members, add a cursor.

### 5.4 `PATCH /api/v1/members/{user_id}` (owner)
- Body `MemberRoleIn`. Path `user_id` must be a UUID (otherwise 422).
- `200 MemberOut` for T after the change, with `actions` recomputed with the new owner count. No-op requests also return 200 with the current state (idempotent).
- Errors: 401, 403 `forbidden`, 429, 422, 404 `member_not_found`, 403 `cannot_change_owner`, 409 `last_owner`, 503.
- Takes effect on the target's next request: the auth dependency reads the role from `home_members` on every request, and nothing caches it.

### 5.5 `DELETE /api/v1/members/{user_id}` (owner)
- `204`. Deletes the `users` row. The cascade removes T's `home_members` row and **all** T's `sessions` in the same transaction, so every device of T gets 401 on its next request.
- `user_id == caller` gives 403 `use_delete_my_account` (checked before the lock; the app never offers it).
- Errors: 401, 403 `forbidden`, 429, 422, 403 `use_delete_my_account`, 404 `member_not_found`, 403 `cannot_delete_owner`, 503.
- Idempotency: a second delete of the same id returns 404 `member_not_found`. The app treats 404 on delete as "already gone" (8.6).

### 5.6 `POST /api/v1/me/delete` (any signed-in user)
Steps, in order:
1. Auth (401).
2. Per-user action limit (429).
3. Body `DeleteAccountIn` (422).
4. `auth_limiter.check_login(email)`: 429 if this email already has `LOGIN_FAILS_PER_EMAIL` failures in 15 minutes.
5. Verify the password with Argon2 in a thread, **before** the lock. If it is wrong: `record_login_failure(email)`, then 403 `wrong_password`.
6. Lock. Re-read the caller's row. If it is missing, 401 (deleted meanwhile). If the caller is an owner and N = 1, 409 `last_owner`.
7. Delete the `users` row (cascade), commit.
8. `204`.
- The client does **not** call `/auth/logout` afterwards; the session is already gone.
- Calling it again with the same token gives 401 (the session no longer exists).
- A correct password does not clear the per-email failure count (the account is deleted anyway; the count expires by itself).

### 5.7 Registration endpoints
**`GET /api/v1/server/registration`** (owner): `200 RegistrationOut`.

**`PUT /api/v1/server/registration`** (owner, action-limited):
- Body `RegistrationIn`.
- If locked, 409 `registration_locked` and nothing changes.
- Otherwise it sets `server_settings.registration_open` and `updated_at`, and returns `200 RegistrationOut`. Idempotent.
- No household lock is needed: it is a single-row update with no cross-row rule. `register` reads the column under the lock, so a registration either completes before the switch-off commits or is refused.

**`GET /api/v1/auth/registration`** (public):
- `200 RegistrationStatusOut { "open": bool }` with the effective state, and `Cache-Control: no-store`.
- It goes through the `/auth` router's per-IP limiter (`AUTH_RATE_LIMIT_PER_MINUTE`).
- One primary-key read. It returns nothing else: no user count, no lock reason, no home name.

**`POST /api/v1/auth/register`** (changed). Steps:
1. Hash the password first (outside the lock).
2. Lock.
3. Read `server_settings`. If not effectively open, 403 `registration_disabled` before the email insert, so a closed server never reveals whether an email exists (the existing test keeps passing).
4. Insert the user (409 `email_taken` on `IntegrityError`).
5. Role = `owner` if `count(owners) == 0`, else `member`.
6. Insert membership and session. Claim the home name if the new user is the owner.
7. Commit.

The `begin_nested` savepoint and the "retry once as member" logic are removed. The lock makes them unnecessary.

**`/me`** is unchanged in shape (`{ user, home: { server_id, name, role } }`). `role` is read live on every request. No owner count or registration state is added; the screens that need them use the endpoints above.

### 5.8 Household lock and races (ADR 0007)
`member_service.lock_household(db)`:
```
UPDATE server_settings SET members_version = members_version + 1 WHERE id = 1
```
- If 0 rows are updated, raise `ServerSettingsMissingError`.
- It must be the **first write** of its transaction. The services make every decision-relevant read **after** it: the caller's role, the target's row, the owner count.
- On SQLite the pysqlite driver opens the transaction at the first write, so the reads that follow see the latest committed state.
- On PostgreSQL the row lock serialises the transactions, and READ COMMITTED gives each later statement a fresh snapshot.
- Every membership-changing transaction takes this one lock first, so there are no deadlocks.

| Race | Outcome |
| --- | --- |
| Owners A and B (the only two) both delete their own accounts | One gets 204. The other re-reads N = 1 under the lock and gets 409 `last_owner`. One owner remains. |
| A steps down while B deletes their own account (two owners) | Whichever is second sees N = 1 and gets 409. |
| A deletes member M while owner B promotes M | Serialised. If the promote is first, the delete sees an owner and gets 403 `cannot_delete_owner`. If the delete is first, the promote gets 404. |
| A promotes M while M deletes their own account | Serialised. Either M is gone (404 for A), or M is an owner who is not the last one (M's delete succeeds). |
| Owner A uses two phones: phone 1 steps down while phone 2 deletes a member | Phone 2's caller re-check under the lock sees `member` and gets 403 `forbidden`. |
| Two first registrations on a fresh server | Serialised by the lock: exactly one owner (the existing tests stay). |
| Owner turns registration off while someone registers | The registration either committed before (that account exists) or sees the switch off and gets 403. |
| Lock wait longer than 5 s on SQLite | `OperationalError` "database is locked", mapped to 503 `service_unavailable`. The transaction is rolled back; nothing is half-done. |

---

## 6. WebSocket / MQTT
Not used. When the WebSocket hub arrives it should push `member.role_changed` and `member.deleted` events, so other phones update at once (Later).

---

## 7. Database schema

### `home_members` (after 0003)
Unchanged columns: `user_id` PK and FK `users.id` ON DELETE CASCADE, `role` with CHECK `ck_home_members_role_valid`, `created_at`. **`ux_home_members_single_owner` is dropped.** No index replaces it: counting owners scans a table of a few rows.

### `server_settings` (after 0003)
| Column | Type | Constraints |
| --- | --- | --- |
| registration_open | Boolean | NOT NULL, server default true (`sa.true()`: `1` on SQLite, `true` on PostgreSQL) |
| members_version | Integer | NOT NULL, server default `0`. Bumped by every household-lock transaction; doubles as a change counter |

The model declares the same `server_default`s, so `compare_metadata` stays empty.

### Migration `0003_multiple_owners` (`down_revision = "0002_server_is_home"`)
**`upgrade()`**
1. `op.drop_index("ux_home_members_single_owner", table_name="home_members")`.
2. `op.add_column("server_settings", registration_open Boolean NOT NULL server_default sa.true())`.
3. `op.add_column("server_settings", members_version Integer NOT NULL server_default "0")`.
- Both databases support adding a NOT NULL column with a default without a table rebuild.
- Existing data is untouched. Registration's effective state is unchanged after the upgrade, because the column is true and `REGISTRATION_ENABLED` still applies (ADR 0008).

**`downgrade()`**: restores the 0002 shape and the "at most one owner" rule. Steps:
1. Read every owner row (`user_id, created_at`) and `server_settings` (all columns).
2. If there is more than one owner, keep the earliest `created_at` (ties broken by `user_id` as a string, the same rule as 0002) as owner. Update the others to `member`, and log a warning through the `alembic` logger: "N owners were made members so that the older version's single-owner rule holds: <ids>."
3. If `registration_open` is false, log a warning: "Registration was turned off in the app. Set REGISTRATION_ENABLED=false before starting the older server, or registration will be open."
4. Rebuild `server_settings` without the two columns, using 0002's portable pattern: read the row, drop the table, create it exactly as in 0002 (same CHECK, PK and UNIQUE names), `bulk_insert`. Not `batch_alter_table`: Alembic's SQLite batch mode does not reflect CHECK constraints, so `ck_server_settings_single_row` would be lost.
5. Recreate `ux_home_members_single_owner` exactly as in 0002 (`sqlite_where` and `postgresql_where`).
- The downgrade is lossy by design (extra owners become members, the switch state is dropped), and it says so in the log.

**Before upgrading the real database** (README, U7): stop the API, back up `data/smart_home.db` with its `-wal`/`-shm` files (or `sqlite3 ... ".backup ..."`), then run `alembic upgrade head`. Check: `alembic current` shows `0003_multiple_owners`, and the existing account still signs in as owner.

---

## 8. Mobile app (`smart-home-mobile-app/`)
No new npm dependency and no native change. Everything ships through Metro to the installed dev client (`RefreshControl`, `Switch`, `Modal`, `Alert`, `AppState` and `AccessibilityInfo` are React Native core).

### 8.1 Files
```
src/api/
  client.ts          RequestOptions.method adds 'PATCH' | 'PUT' | 'DELETE'
  types.ts           + MemberAction, MemberOut, MembersOut, MemberRoleIn, DeleteAccountIn,
                       RegistrationOut, RegistrationIn, RegistrationStatusOut
  members.ts         new: getMembers, changeRole, deleteMember; useMembers(); MEMBERS_QUERY_KEY
  account.ts         new: deleteMyAccount(password)
  registration.ts    new: getRegistration, setRegistration, getRegistrationStatus;
                       useRegistration(); REGISTRATION_QUERY_KEY
src/members/messages.ts   new: every user-facing string of this design (section 8.9)
src/components/
  PrimaryButton.tsx  + variant 'danger' (red fill, white text) and 'dangerLink' (red text)
  ErrorBanner.tsx    + tone?: 'error' | 'info' (info: blue-grey, accessibilityLiveRegion polite)
  RoleBadge.tsx      new: "Owner" / "Member" pill; "You" pill variant
  NavCard.tsx        new: pressable card (title, caption, chevron), like ComingSoonCard
  BottomSheet.tsx    new: core Modal (transparent, slide), backdrop and Back close it
src/screens/
  MembersScreen.tsx  new
  AccountScreen.tsx  new
  DashboardScreen.tsx  + NavCards, RefreshControl, refetch on focus
  RegisterScreen.tsx   + closed state
  LoginScreen.tsx      notice with tone
src/navigation/{types.ts,RootNavigator.tsx}  AppStack + Members, Account
src/store/authStore.ts  notice becomes { message, tone } | null; signOut(notice?)
src/App.tsx             AppState -> invalidate ['me'] when the app becomes active
```

### 8.2 API client and queries
- `request()` accepts `PATCH`, `PUT` and `DELETE`. The 401 rule is unchanged: only a 401 on a request that carried the token signs out. 403, 404 and 409 never sign out.
- Queries:
  | Key | Endpoint | Options |
  | --- | --- | --- |
  | `['me']` (existing) | `GET /me` | `staleTime` 5 min (unchanged). Invalidated on app foreground, on Dashboard focus (not the first mount), on pull-to-refresh, and after any own role change or a 403 `forbidden` |
  | `['members']` | `GET /members` | `staleTime: 0`, `refetchOnMount: 'always'`; enabled only when `me.home.role === 'owner'` |
  | `['registration']` | `GET /server/registration` | `staleTime: 0`; owner only |
  | `['registrationStatus']` | `GET /auth/registration` (`auth: false`) | Register screen only, `staleTime: 0`, `retry: 0` |
- All caches are cleared on sign-out and server switch (existing `queryClient.clear()`).
- Mutations (`useMutation`) are pessimistic (M8). On settle they invalidate `['members']`, plus `['me']` when the target is the caller. Only one member mutation runs at a time: all row actions are disabled while one is pending.

### 8.3 Auth store: notices and forced sign-out
- `notice: { message: string; tone: 'error' | 'info' } | null`. The existing E9 and E11 uses become `tone: 'error'`.
- `signOut(notice?)` sets the notice after clearing state. It is shown on Login by `ErrorBanner` with that tone, and cleared when the user submits.
- `onUnauthorized` (a 401 on a token-carrying request) calls `signOut({ message: SIGNED_OUT_NOTICE, tone: 'info' })`: "You've been signed out. Please sign in again."
  - This covers expiry, logout elsewhere and deletion by an owner alike. The server deliberately does not say which (design 001).
  - The user-initiated Logout passes no notice.
- After a successful self-delete: `signOut({ message: ACCOUNT_DELETED_NOTICE, tone: 'info' })`: "Your account has been deleted."
- `App.tsx`: an `AppState` listener invalidates `['me']` when the state becomes `active` and the user is signed in. This is how a promoted or demoted user's Dashboard catches up.

### 8.4 Navigation
- `AppStackParamList` adds `Members: undefined` and `Account: undefined`. The native headers are titled "Members" and "Account", with the default Back.
- No guard in the navigator. The Dashboard shows the Members card to owners only, and the server refuses members anyway. If the Members screen gets 403 `forbidden`, it reacts as in 8.6.

### 8.5 Dashboard (changed)
- Below "Switch server" and above the Coming-soon cards, a heading "Your home" with:
  - **Members** `NavCard` (owners only): caption "Manage people and registration", testID `card-members`, accessibilityLabel "Members", accessibilityHint "Opens the list of people in this home".
  - **Account** `NavCard` (everyone): caption "Your details and account", testID `card-account`, accessibilityLabel "Account".
- While `me` is loading, neither card shows. If `me` failed and there is no data, only Account shows (it does not depend on the role).
- `ScrollView` gets a `RefreshControl`. Pulling refetches `['me']`.
- `useFocusEffect` refetches `['me']` when the screen regains focus (not on the first mount, where the seeded or just-fetched data is used).

### 8.6 Members screen (owners)
Layout, top to bottom (white background, padding 24, the same type scale as the Dashboard):
1. **Registration card** (8.7).
2. Heading "People in this home ({count})".
3. One card per person (`#F3F5F8`, radius 12, like `ComingSoonCard`):
   - Row 1: **name** (17, semibold), then a "You" pill when `is_you`, then on the right the `RoleBadge` ("Owner" blue `#1A5FD0` on `#E6EEFB`, "Member" grey `#5F6B7A` on `#E3E7ED`).
   - Row 2: email (14, grey).
   - Row 3: actions as link buttons, only those in `actions`:
     - `make_owner`: "Make owner"
     - `make_member` on your own row: "Step down to member"
     - `delete`: "Delete account" (`dangerLink`)
   - Captions where nothing is offered:
     - Your own row as the last owner: "You're the only owner. A home needs at least one owner."
     - Another owner's row: "Owners manage their own role and account."
     - Your own row as an owner who can step down gets no caption.
   - Accessibility: the card is not one big button. Each action is its own button with a full label:
     - "Make {name} an owner"
     - "Step down to member"
     - "Delete {name}'s account"
     
     The name line has `accessibilityLabel` "{name}, {Owner|Member}{, you}".
   - testIDs: card `member-{user_id}`, role badge `member-role-{user_id}`, buttons `button-make-owner-{user_id}`, `button-step-down-{user_id}`, `button-delete-account-{user_id}`. They are explicit, because the derived ids would repeat on every row.
4. When the list holds only you, a hint: "Only you so far. When registration is on, people who create an account on this server join your home as members."

States:
- **Loading** (first load): three grey skeleton cards with `accessibilityLabel="Loading members"` and `busy`.
- **Error without data**: `ErrorBanner` with "Can't reach your home server" (network) or the generic message, and Retry. If cached data exists, the list stays and the banner shows above it.
- **Pull-to-refresh**: `RefreshControl` refetches `['members']`, `['registration']` and `['me']`.

Actions (pessimistic):
- **Make owner**: `Alert` "Make {name} an owner?", text "{name} will be able to manage members and registration, and make other people owners. Only {name} can undo this, by stepping down." Buttons "Cancel" and "Yes, make owner". On success, announce "{name} is now an owner." (`AccessibilityInfo.announceForAccessibility`) and refresh.
- **Step down to member** (own row): `Alert` "Step down to member?", text "You will no longer be able to manage members or registration. Another owner can make you an owner again." Buttons "Cancel" and "Yes, step down". On success: invalidate `['me']`, show `Alert` "You're now a member" / "You can no longer manage members." with OK, then `navigation.goBack()` to the Dashboard. The Members card disappears there.
- **Delete account**: `Alert` "Delete {name}'s account?", text "{name} will be signed out on all their devices and can't sign in again. This can't be undone." When registration is open it adds: "While registration is on, they could create a new account." Buttons "Cancel" and "Yes, delete" (`style: 'destructive'`). On success, announce "{name}'s account was deleted." and refresh.
- The confirm labels differ from the row buttons ("Yes, ..."), so screen readers and E2E selectors never confuse the dialog with the row behind it.

Refusals (the server's message is shown as is; the app's copies match section 5.2 word for word):
- 409 `last_owner`, 403 `cannot_change_owner`, 403 `cannot_delete_owner`: `Alert` titled "Can't do that" with the server message, then refresh the list (someone else may have changed it).
- 404 `member_not_found`: `Alert` "Already removed" / "This person is no longer a member of this home." then refresh.
- 403 `forbidden`: invalidate `['me']`, `Alert` "You're no longer an owner of this home." with OK, then `goBack()`.
- 429: banner with the server message. Network: banner "Can't reach your home server. Check your connection." Nothing changed on the server, so the list is not refreshed.
- 401: the global sign-out (8.3).

### 8.7 Registration card (on the Members screen)
- Card heading "Registration". A row with the text "Allow new accounts" and a core `Switch` (`accessibilityLabel="Allow new accounts"`, testID `switch-registration`, `accessibilityRole="switch"`, `accessibilityState={{ checked, disabled }}`).
- The description under it depends on the state:
  - On: "On. Anyone who can reach this server can create an account. New accounts join your home as members."
  - Off: "Off. Nobody can create a new account. People who already have one can still sign in."
  - Locked: "Off. Locked by the server setting REGISTRATION_ENABLED=false. Change that setting on the server to use this switch." The switch is off and disabled.
- Toggling needs no confirmation (it can be undone at once and is not destructive). While saving, the switch shows the requested value, disabled, with a small `ActivityIndicator`. On success, set the query data from the response and announce "Registration turned on" or "Registration turned off". On failure, move back and show the message in a banner inside the card (409 `registration_locked` shows the server message and refetches).
- Loading: the switch is disabled, and the description reads "Checking registration…". Error: "Couldn't load the registration setting." with Retry.

### 8.8 Account screen (everyone)
- Details, as label and value rows (label 13 grey, value 16):
  - Name
  - Email
  - Phone (the stored E.164 value, or "Not added")
  - Role ("Owner" or "Member")
  - Home (`me.home.name`, hidden when null)
  - Server (`displayAddress`)
  
  Read-only. Editing is out of scope. **Superseded (2026-12-16):** an "Edit" link and an owner-only "Rename" for the home are added ([update design](001-002-update-sign-ins-and-edit-details.md) 4.9).
- Section heading "Delete my account". Text: "This deletes your account from this home server and signs you out on all your devices. This can't be undone."
  - **Member, or owner with another owner**: `PrimaryButton` variant `danger` "Delete my account" (testID `button-delete-my-account`).
  - **Last owner** (role owner and `['members']` gives `owner_count === 1`): no button. Instead: "You're the only owner of this home, so you can't delete your account yet. A home needs at least one owner. Make someone else an owner on the Members page first." and a link button "Go to Members" (navigates to Members).
  - Owner while `['members']` is loading: the button shows disabled. If it failed: the button shows enabled (the server still refuses with 409, shown in the sheet).
- **Delete sheet** (`BottomSheet`, opened by the button):
  - Title "Delete your account?". Text: "Enter your password to confirm. You will be signed out on all your devices and can't sign in again with this account."
  - `TextField` "Password" (`secureTextEntry`, `autoComplete="password"`, testID `input-password`).
  - Buttons: `danger` "Delete my account" (testID `button-confirm-delete-account`, loading while sending) and link "Cancel".
  - Client check: empty gives "Enter your password." under the field.
  - Errors:
    - 403 `wrong_password`: under the field.
    - 409 `last_owner`, 429, network and 5xx: a banner inside the sheet.
  - The sheet stays open on error and keeps the typed password. The password is cleared when the sheet closes.
  - Back and the backdrop close it, except while sending.
  - Success: close the sheet, `signOut({ message: "Your account has been deleted.", tone: 'info' })`. The navigator shows Login (no manual navigation).

### 8.9 Register screen: closed state
- On mount, query `['registrationStatus']`.
  - While loading, show the form as today, so a slow or old server never blocks it.
  - If `open === false`, replace the form with a panel:
    - Heading "Registration is closed on this server"
    - Text "Ask an owner of this home to turn on registration in the app, then try again."
    - `PrimaryButton` "Try again" (refetch)
    - Link "Back to sign in" (`navigation.navigate('Login')`)
  - If the status call fails (network, 404 from an older server, 429), show the form. The server still decides.
- A 403 `registration_disabled` on submit also switches to the closed panel. It replaces today's banner, and the typed values are discarded.
- Login's "Create an account" link stays visible always. The Register screen explains the state.

### 8.10 User-facing strings (exact, in `src/members/messages.ts`; server-sent texts must match section 5.2)
| Where | Text |
| --- | --- |
| Dashboard heading | Your home |
| Dashboard card | Members / Manage people and registration |
| Dashboard card | Account / Your details and account |
| Members section | People in this home ({count}) |
| Members badges | You / Owner / Member |
| Members buttons | Make owner / Step down to member / Delete account |
| Last-owner caption | You're the only owner. A home needs at least one owner. |
| Other-owner caption | Owners manage their own role and account. |
| Only-you hint | Only you so far. When registration is on, people who create an account on this server join your home as members. |
| Confirm promote | Make {name} an owner? / {name} will be able to manage members and registration, and make other people owners. Only {name} can undo this, by stepping down. / Cancel / Yes, make owner |
| Confirm step down | Step down to member? / You will no longer be able to manage members or registration. Another owner can make you an owner again. / Cancel / Yes, step down |
| Confirm delete | Delete {name}'s account? / {name} will be signed out on all their devices and can't sign in again. This can't be undone. [+ While registration is on, they could create a new account.] / Cancel / Yes, delete |
| After promote | {name} is now an owner. |
| After step down | You're now a member / You can no longer manage members. |
| After delete | {name}'s account was deleted. |
| Refusal title | Can't do that |
| Already gone | Already removed / This person is no longer a member of this home. |
| Lost ownership | You're no longer an owner of this home. |
| Registration heading / label | Registration / Allow new accounts |
| Registration on | On. Anyone who can reach this server can create an account. New accounts join your home as members. |
| Registration off | Off. Nobody can create a new account. People who already have one can still sign in. |
| Registration locked | Off. Locked by the server setting REGISTRATION_ENABLED=false. Change that setting on the server to use this switch. |
| Registration loading / error | Checking registration… / Couldn't load the registration setting. |
| Registration announcements | Registration turned on / Registration turned off |
| Account section | Delete my account / This deletes your account from this home server and signs you out on all your devices. This can't be undone. |
| Account last owner | You're the only owner of this home, so you can't delete your account yet. A home needs at least one owner. Make someone else an owner on the Members page first. / Go to Members |
| Account phone empty | Not added |
| Delete sheet | Delete your account? / Enter your password to confirm. You will be signed out on all your devices and can't sign in again with this account. / Delete my account / Cancel |
| Delete sheet errors | Enter your password. / That password is incorrect. |
| Login notices (info) | Your account has been deleted. / You've been signed out. Please sign in again. |
| Register closed | Registration is closed on this server / Ask an owner of this home to turn on registration in the app, then try again. / Try again / Back to sign in |
| Members loading (a11y) | Loading members |
| Existing, reused | Can't reach your home server / Can't reach your home server. Check your connection. / Something went wrong. Please try again. / Retry |

### 8.11 Accessibility
- Every action is a separate button of at least 48 dp, with a label that names the person.
- Badges are part of the name line's label, not separate focus stops.
- The Switch has role `switch` with a checked state.
- Successful actions are announced. Errors use `ErrorBanner` (`accessibilityRole="alert"`) or a native `Alert` (read by TalkBack).
- `BottomSheet` sets `accessibilityViewIsModal` and focuses its title when it opens.

---

## 9. Security notes
- **The server is the authority.** Every rule in 5.1 is enforced in `member_service` under the household lock. Hidden buttons are only UX. Members get 403 on every owner endpoint, even when they call it directly. Tests call each endpoint as a member.
- **Re-check under the lock.** The role from the auth dependency is only a fast first check. Writes re-read the caller's row after taking the lock, so a role change racing a request cannot slip through (ADR 0007).
- **Self-delete needs the password.** Argon2 verification runs before the lock. Failures share the per-email login failure budget, so a stolen token gives no extra guesses. Wrong password is 403, so the client never signs out on it. The password travels in the JSON body only, and `/me/delete` bodies are never logged, the same as `/auth/*`.
- **Deletion is immediate and total.** Hard delete with `ON DELETE CASCADE` removes the membership and every session in one transaction. A test checks that `PRAGMA foreign_keys` is on (it is, design 001) and that the sessions are gone.
- **No privilege escalation:**
  - A member cannot promote themselves (403).
  - An owner cannot demote or delete another owner, so a compromised owner token cannot lock the other owners out.
  - The last owner cannot leave, so the home is never ownerless (an ownerless home's next registrant would become owner).
- **Registration:**
  - `REGISTRATION_ENABLED=false` is a hard lock the app cannot override.
  - The public status endpoint reveals one bit that a registration attempt reveals anyway. It is rate-limited.
  - `server-info` still reveals nothing about the household.
  - A closed server answers 403 before any email lookup (no account enumeration).
- **Personal data:**
  - Members' emails are visible to owners only. Phones are not exposed to anyone else.
  - No member data in logs. Migration warnings log user ids only, never names or emails.
- **Rate limits:** per-user action limit (30 per minute), per-email password failures (5 per 15 minutes), per-IP on the public status endpoint. All in memory (single process, as before).
- **Transport and tokens:** unchanged (design 001, section 9).

---

## 10. Failure cases
| Case | Behaviour |
| --- | --- |
| Member calls any owner endpoint directly | 403 `forbidden`, nothing changes |
| Owner tries to demote or delete another owner (direct API call) | 403 `cannot_change_owner` / `cannot_delete_owner` |
| Last owner steps down or deletes self | 409 `last_owner`. The app does not offer either action, and explains why |
| Two owners leave at the same moment | One succeeds, the other gets 409 (5.8) |
| Target deleted between list load and action | 404 `member_not_found`; the app says "Already removed" and refreshes |
| Caller lost ownership (own other phone stepped down) | 403 `forbidden`; the app refetches `/me`, says so, and goes back to the Dashboard |
| Deleted user's other phones | Next request gets 401, and the app shows Login with "You've been signed out. Please sign in again." Login then gives "Email or password is incorrect" |
| Wrong password on self-delete | 403 `wrong_password` under the field; the sheet stays open |
| Six wrong passwords in 15 minutes | 429 with `Retry-After`; login for that email is also limited for the window (shared budget) |
| Network drops after a self-delete was sent | The app shows the network error and stays signed in locally. If the server did delete, the next request gets 401 and the app signs out with the generic notice |
| Registration switched off while someone fills in the form | Their submit gets 403; the Register screen shows the closed panel |
| `REGISTRATION_ENABLED=false` | The switch shows locked; `PUT` gives 409 `registration_locked`; the public status is `open: false` |
| Older server (before 002) with the new app | `GET /auth/registration` is 404, so the form shows as today. The owner's Members card leads to a 404 on `/members`, shown as the generic error with Retry. App and server ship together (ADR 0005), so this is only a dev situation |
| SQLite lock wait over 5 s | 503 "Server is busy, try again."; nothing changed |
| Downgrade 0003 with two owners | The earliest owner stays, the others become members; a warning is logged |
| Downgrade 0003 with registration switched off | Warning to set `REGISTRATION_ENABLED=false`; otherwise registration opens on the old code |
| Home with no owner (only by editing the database by hand) | The next registration becomes owner if registration is open. If it is closed, re-open it with `sqlite3` (README) |

---

## 11. Test plan headings

### Backend (`smart-home-api/tests/`)
1. **Migration 0003** (`tests/test_migrations.py`, `tests/test_migration_0003.py`):
   - At head: no `ux_home_members_single_owner`; the role CHECK is still there; `server_settings` has `registration_open = true` and `members_version = 0` on fresh and on upgraded databases.
   - Two `owner` rows are accepted.
   - Data upgrade from a seeded 0002 database keeps every row.
   - Downgrade with 3 owners keeps the earliest as owner and logs the warning (caplog).
   - Downgrade with the switch off logs the registration warning.
   - After downgrade the 0002 shape is exact (CHECK `ck_server_settings_single_row` present, the unique index back), and upgrade again works.
   - `compare_metadata` is empty. Update the 0002 tests that assert the index at head so they assert it at revision 0002 only.
2. **Rule function** (`tests/test_member_rules.py`): every cell of the 5.1 table through `check_action`, and `actions` for each row kind (self as last owner, self with another owner, other member, other owner).
3. **Members API** (`tests/api/test_members.py`):
   - GET: list shape, sort order, `is_you`, `actions`, `owner_count`, no phone in the body, `Cache-Control: no-store`.
   - PATCH: promote; promote no-op; step down with 2 owners; step down as the last owner (409 with the exact message); demote another owner (403); demote a member (no-op 200); unknown id (404); bad UUID (422); bad role (422); extra field (422).
   - DELETE: member deleted, their sessions and membership gone, their old token gets 401, their login gets the generic 401; owner target (403); self (403 `use_delete_my_account`); unknown (404); repeated delete (404).
   - A member calling each endpoint gets 403, including with an invalid body (403 before 422).
   - The role change takes effect on the target's next `/me`.
4. **Delete my account** (`tests/api/test_me_delete.py`):
   - Member: 204, then the token gets 401 and every other session of that user gets 401.
   - Owner with another owner: 204.
   - Last owner: 409, nothing deleted.
   - Wrong password: 403, the failure is counted, and the 6th attempt gets 429 (and so does login for that email).
   - Missing or empty password: 422.
   - Second call with the same token: 401.
5. **Races** (`tests/api/test_member_races.py`, `asyncio.gather` on the file-based SQLite test database):
   - Two last owners delete themselves at once: exactly one 204 and one 409, one owner left. Run it 20 times in a loop to catch interleavings.
   - Step down racing self-delete.
   - Promote racing delete of the same member (the outcome is one of the two legal end states, never both applied).
   - Ten concurrent registrations on a fresh server: exactly one owner (the existing test stays green after the savepoint code is removed).
   - Lock timeout gives 503 (simulate with a held write transaction and a short `busy_timeout` in the test engine).
6. **Registration** (`tests/api/test_registration.py`):
   - Owner GET and PUT; PUT idempotent; the value survives a new app instance (restart).
   - Locked by env: GET shows `locked: true, open: false`, PUT gives 409, register gives 403.
   - Switch off: register gives 403 with the new message, before the email lookup (no 409 for a taken email); login still works.
   - Switch on again: register gives 201 as member.
   - Public `GET /auth/registration`: no token needed, exact keys, `no-store`, counted by the per-IP limiter.
   - A member gets 403 on GET and PUT.
7. **Rate limits**: the 31st member action in a minute gets 429 with `Retry-After`; the limiter resets between tests (autouse fixture).
8. **Error format**: every new error matches the uniform schema, with the exact messages from 5.2.

### Mobile (`smart-home-mobile-app/__tests__/`)
1. `api/client`: PATCH, PUT and DELETE send the method and body; 403, 404 and 409 never call `onUnauthorized`.
2. `api/members`, `api/account`, `api/registration`: paths, methods, `auth: false` on the public status call, query keys.
3. `authStore`: `signOut(notice)` sets the notice with its tone; `onUnauthorized` sets the "signed out" info notice; plain Logout sets none; E9 still uses the error tone.
4. Components: `PrimaryButton` danger variants (role, label, testID unchanged); `ErrorBanner` info tone; `RoleBadge`; `NavCard` (role button, label, hint); `BottomSheet` (Back and backdrop close it, but not while busy; `accessibilityViewIsModal`).
5. `DashboardScreen`: Members card only for owners; Account card for everyone; pull-to-refresh refetches `me`; a role change in `me` shows or hides the Members card.
6. `MembersScreen`:
   - Skeleton, then the list; "You" pill; badges; only the offered actions render; captions for last owner and other owners; only-you hint.
   - Each confirmation's exact text, and "Cancel" does nothing.
   - Promote, step down (goes back) and delete success paths.
   - 409, 403 `cannot_*`, 404, 403 `forbidden` (goes back and refetches `me`), 429 and network handling.
   - Actions are disabled while a mutation is pending; pull-to-refresh refetches all three queries.
7. Registration card: on, off and locked texts; toggling shows pending then the result; a failure moves the switch back with a message; 409 locked refetches; the switch's accessibility state.
8. `AccountScreen`:
   - Details and "Not added" phone.
   - Member sees the button; the last owner sees the explanation and "Go to Members"; an owner with another owner sees the button.
   - Sheet: empty password error; 403 under the field; 409 banner; success signs out with "Your account has been deleted." and does not call logout.
9. `RegisterScreen`: closed status shows the panel; open or failed status shows the form; 403 on submit switches to the panel; "Try again" refetches.
10. `LoginScreen`: info notices render with the info tone and clear on submit.
11. `RootNavigator`: the AppStack has Members and Account.
12. `App`: `AppState` going to `active` invalidates `['me']` when signed in, and does nothing when signed out.

### E2E (Maestro, `smart-home-mobile-app/e2e/`)
These flows need an owner they control, so they run against a **members test API on port 8003** with a database created fresh before each run. They also run on phones that refuse `clearState`: no flow clears app data. Each flow:
1. Starts with `subflows/launch-clean.yaml` (signs out through the UI).
2. Switches the app to `localhost:8003` with `subflows/use-server.yaml` (Change server on Login, only if needed).
3. Seeds accounts through the API with `scripts/members-api.js` (Maestro `runScript` with its `http` helper, run on the host against `http://localhost:8003`).

The seed script:
- Ensures the fixed owner `e2e.owner@example.com` exists and is the **only** owner. It registers it on a fresh database; otherwise it logs in, then logs in as any other `e2e.` owner with the shared test password and deletes that account through `/me/delete`.
- Ensures registration is on.
- Creates fresh members with unique `e2e.m.<timestamp>@example.com` emails.
- Returns their ids, emails and tokens in `output`.
- Fails with "Recreate the members test database (see README)" if the fixed owner is not an owner.

Flows:
1. **`members-promote.yaml`**:
   - Seed one member M. The owner signs in, opens Dashboard, then Members.
   - Sees their own row with "You" and "Owner", and M with "Member".
   - Taps `button-make-owner-{M}`, sees "Make … an owner?", taps "(?i)yes, make owner"; M's badge shows "Owner".
   - Logs out and signs in as M; the Dashboard shows `card-members` ("shows on both people's apps").
2. **`members-delete.yaml`**:
   - Seed member D (with D's API token). The owner deletes D ("Yes, delete"), and D's card disappears.
   - A script step checks that D's token now gets 401 on `/me`.
   - Log out, sign in as D: "Email or password is incorrect".
3. **`members-last-owner.yaml`**:
   - The owner (sole owner after the seed) opens Account: sees "You're the only owner of this home…", and `button-delete-my-account` is not visible.
   - Opens Members: own row shows "You're the only owner. A home needs at least one owner." and no step-down button.
   - A script step calls `POST /me/delete` with the right password and expects 409 `last_owner`.
4. **`registration-toggle.yaml`**:
   - The owner opens Members and turns `switch-registration` off; "Off. Nobody can create…" shows.
   - Log out, then Create an account: "Registration is closed on this server". Back to sign in.
   - The owner signs in and turns it on. Log out, then Create an account: the form ("Create your account") shows.
   - The seed's "ensure on" protects later flows if this one fails midway.
5. **`member-no-members.yaml`**:
   - Seed member X. X signs in: `card-members` is not visible and `card-account` is. Account shows "Member" and "Delete my account".
   - A script step with X's token: `GET /members`, `PUT /server/registration` and `PATCH /members/{owner}` all give 403.
6. **`account-delete-self.yaml`**:
   - Seed member Y. Y signs in, opens Account, then Delete my account.
   - A wrong password shows "That password is incorrect."; the right password lands on Login with "Your account has been deleted."
   - Signing in as Y gives "Email or password is incorrect".

---

## 12. Later (noticed, not built now)
- Live updates of roles and deletions to other phones through the WebSocket hub (`member.role_changed`, `member.deleted`), instead of refresh on focus.
- Owner approval or invite codes for new members (still needed before the camera stage, design 001 Q17). The switch here is the coarse control.
- Blocking re-registration of deleted emails (tombstone of an email hash), if M1 is answered "yes".
- Re-entering the password (or biometrics) for owner actions (M2).
- A server command (`python -m app.cli ...`) to promote a user or reopen registration when a home has no usable owner (lost password), together with password reset.
- Audit log of member changes (who changed whom, when); `members_version` already counts changes.
- Per-member camera permissions; editing profile; transferring the home name.
- "Signed-in devices" list per user.
- Shared rate-limit store if a second API process is ever added.

---

## 13. Task list (developer: one task at a time, in order)
Each task ends with the project's standard checks green:
- Backend: `ruff check . && mypy app && pytest -q`.
- Mobile: `npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest`.

No task adds a native dependency, so the installed dev client keeps working without `npx expo run:android`.

### Backend

**U1. Migration 0003 and models: several owners, registration switch, lock column**
- Files: `smart-home-api/app/models/home.py` (remove the `Index`), `app/models/server_settings.py` (`registration_open`, `members_version` with `server_default`s), `alembic/versions/0003_multiple_owners.py` (new, section 7), `tests/test_migrations.py` (head assertions), `tests/test_migration_0003.py` (new), and `tests/test_migration_0002_edges.py` (index assertions only at revision 0002).
- Done when:
  - Every case in section 11 backend item 1 passes, including the 3-owner downgrade, the registration warning, the exact 0002 shape after downgrade (CHECK kept), and upgrade again.
  - `compare_metadata` is empty; `alembic upgrade head` and `alembic downgrade base` work on a fresh file.
  - The migration uses SQLAlchemy and Alembic constructs only, and no `batch_alter_table` for `server_settings`.
  - Manual check on a **copy** of the real database: upgrade, sign in still works as owner, `registration_open = 1`; downgrade and upgrade again work. The developer reports the result.

**U2. Household lock; register uses the stored switch and the lock**
- Files: `app/services/member_service.py` (new, `lock_household` and `count_owners` only), `app/services/server_service.py` (`registration_state(settings, row) -> (open, locked)`), `app/services/auth_service.py` (section 5.7 register steps; remove `begin_nested` and the retry; new 403 message), `app/core/errors.py` (map SQLAlchemy `OperationalError` whose message contains "database is locked" to 503 `service_unavailable`, unless something already does), and tests: `tests/test_auth_service.py`, `tests/api/test_auth_api.py`, `tests/api/test_server_is_home_extra.py` (message update; concurrency tests unchanged), `tests/test_household_lock.py` (new).
- Done when:
  - Registration is refused (403, new message, before the email lookup) when either the env flag or the column is off, and allowed when both are on.
  - The concurrent first-registration tests still give exactly one owner without the unique index.
  - The lock-timeout case gives 503 and leaves no partial rows.
  - `grep -n begin_nested app/` finds nothing.

**U3. Member rules and `GET /api/v1/members`**
- Files: `app/services/member_service.py` (`check_action`, `allowed_actions`, `list_members`), `app/schemas/member.py` (new), `app/api/deps.py` (`require_owner`, `OwnerDep`), `app/api/v1/members.py` (new, GET only), `app/api/v1/__init__.py`, `tests/test_member_rules.py` (new), `tests/api/test_members.py` (new, GET part).
- Done when:
  - Every cell of the 5.1 table is covered by `check_action` unit tests.
  - GET returns the 5.3 shape, sort order, `is_you`, `actions` and `owner_count`, with no phone and `Cache-Control: no-store`.
  - A member gets 403 `forbidden` with the exact message.

**U4. Change role and delete a member**
- Files: `app/services/member_service.py` (`change_role`, `delete_member`, both under `lock_household` with the caller re-check), `app/api/v1/members.py` (PATCH, DELETE), `app/core/config.py` (`member_actions_per_minute`), `app/core/rate_limit.py` (`ActionRateLimiter`, plus a reset hook), `tests/api/conftest.py` (reset it), `tests/api/test_members.py` (write part), `tests/api/test_member_races.py` (new).
- Done when:
  - Every PATCH and DELETE case in section 11 backend items 3, 5 and 7 passes, with the exact codes and messages from 5.2.
  - A deleted member's sessions and membership are gone in the same transaction, and their token gets 401.
  - The race tests pass 20 iterations in a row.

**U5. Delete my account**
- Files: `app/schemas/member.py` (`DeleteAccountIn`), `app/services/member_service.py` (`delete_own_account`), `app/api/v1/me.py` (`POST /me/delete`, steps in 5.6), `tests/api/test_me_delete.py` (new), `tests/api/test_member_races.py` (self-delete races).
- Done when:
  - Every case in section 11 backend item 4 passes, including the shared password-failure budget with login.
  - Verification happens before the lock (a test with a wrong password never bumps `members_version`).
  - The request body is not logged.

**U6. Registration endpoints**
- Files: `app/schemas/registration.py` (new), `app/services/server_service.py` (`set_registration_open`), `app/api/v1/registration.py` (new, owner GET/PUT), `app/api/v1/auth.py` (public `GET /auth/registration`), `app/api/v1/__init__.py`, `tests/api/test_registration.py` (new).
- Done when every case in section 11 backend item 6 passes, including:
  - "survives restart" (a new app instance on the same database file);
  - the env lock;
  - the public endpoint being counted by the per-IP auth limiter.

**U7. Backend README and settings example**
- Files: `smart-home-api/README.md`, `.env.example` (`MEMBER_ACTIONS_PER_MINUTE=30`; the comment on `REGISTRATION_ENABLED` explains the lock).
- The README covers:
  - the endpoint table (the five new endpoints and the changed register message);
  - "Upgrading to 0003" (backup with `-wal`/`-shm`, upgrade, check);
  - "Who can register" (use the app's switch; `REGISTRATION_ENABLED=false` locks it; recovery SQL `UPDATE server_settings SET registration_open = 1 WHERE id = 1` with `sqlite3` while the API is stopped);
  - "Several owners" (the rules in one short list).
- Done when the README steps work on a fresh clone and the settings test covers the new variable's default.

### Mobile

**U8. API layer for members, account and registration**
- Files: `smart-home-mobile-app/src/api/client.ts` (methods), `src/api/types.ts`, `src/api/members.ts`, `src/api/account.ts`, `src/api/registration.ts` (new), `__tests__/api/client.test.ts`, `__tests__/api/members.test.ts` (new).
- Done when section 11 mobile items 1 and 2 pass and the types mirror section 5's schemas exactly.

**U9. Shared components**
- Files: `src/components/PrimaryButton.tsx` (`danger`, `dangerLink`), `src/components/ErrorBanner.tsx` (`tone`), `src/components/RoleBadge.tsx`, `src/components/NavCard.tsx`, `src/components/BottomSheet.tsx` (new, core `Modal` only), `src/members/messages.ts` (all strings in 8.10), `__tests__/components.test.tsx`.
- Done when:
  - Section 11 mobile item 4 passes.
  - Existing `PrimaryButton` and `ErrorBanner` tests pass unchanged.
  - `package.json` dependencies are unchanged.

**U10. Notices, forced sign-out message, foreground refresh**
- Files: `src/store/authStore.ts` (`notice` with tone, `signOut(notice?)`, `onUnauthorized` notice), `src/screens/LoginScreen.tsx` (render the tone), `src/App.tsx` (`AppState` listener), `__tests__/auth/authStore.test.ts`, `__tests__/auth/tokenBinding.test.ts` (adapt to the notice shape), `__tests__/screens/LoginScreen.test.tsx`, `__tests__/App.test.tsx` (new, or in the navigator test).
- Done when:
  - Section 11 mobile items 3, 10 and 12 pass.
  - E9 and E11 still show on Login with the error tone.

**U11. Navigation and Dashboard entry points**
- Files: `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx` (Members and Account screens; placeholder components are fine until U12 and U14), `src/screens/DashboardScreen.tsx` ("Your home" with the NavCards, `RefreshControl`, refetch on focus), `__tests__/screens/DashboardScreen.test.tsx`, `__tests__/navigation/RootNavigator.test.tsx`.
- Done when:
  - Section 11 mobile items 5 and 11 pass.
  - Existing Dashboard tests (welcome line, server line, Switch server, offline banner, Logout) still pass.

**U12. Members screen: list, actions, confirmations**
- Files: `src/screens/MembersScreen.tsx` (new), `__tests__/screens/MembersScreen.test.tsx` (new).
- Done when:
  - Section 8.6 is implemented with the testIDs listed there, and section 11 mobile item 6 passes.
  - Manual on the dev client against a local API with two accounts: promote, step down and delete work, and the refusals read as in 8.10.

**U13. Members screen: Registration card**
- Files: `src/screens/MembersScreen.tsx` (or `src/components/RegistrationCard.tsx`), `__tests__/screens/RegistrationCard.test.tsx` (new).
- Done when:
  - Section 8.7 is implemented and section 11 mobile item 7 passes.
  - Manual: with `REGISTRATION_ENABLED=false` on the local API the switch shows locked.

**U14. Account screen and Delete my account**
- Files: `src/screens/AccountScreen.tsx` (new), `__tests__/screens/AccountScreen.test.tsx` (new).
- Done when:
  - Section 8.8 is implemented (testIDs `button-delete-my-account`, `button-confirm-delete-account`, `input-password`) and section 11 mobile item 8 passes.
  - Manual: deleting a member account lands on Login with "Your account has been deleted.", and that account can no longer sign in.

**U15. Register screen closed state**
- Files: `src/screens/RegisterScreen.tsx`, `__tests__/screens/RegisterScreen.test.tsx`.
- Done when:
  - Section 8.9 is implemented and section 11 mobile item 9 passes.
  - The existing register and phone tests still pass (they mock the status as open, or leave it failing, which shows the form).

### E2E

**U16. Members test harness: seed script, subflows, README**
- Files: `smart-home-mobile-app/e2e/scripts/members-api.js` (new: modes `seed` and `check`, host-side `http` calls to `http://localhost:8003`, outputs ids, emails and tokens), `e2e/subflows/use-server.yaml` (new: on Login, switch to `${ADDRESS}` through Change server only if "Server: http://${ADDRESS}" is not showing), `e2e/subflows/sign-in.yaml` (new: env EMAIL and PASSWORD, ends on the Dashboard), `smart-home-mobile-app/README.md`.
- The README covers:
  - starting the members test API on 8003 with a **fresh** database each run (`Remove-Item $env:TEMP\e2e-members.db*` first, then `alembic upgrade head` and uvicorn with `AUTH_RATE_LIMIT_PER_MINUTE=1000`);
  - `adb -s emulator-5554 reverse tcp:8003 tcp:8003`;
  - a note that these flows never clear app data, so they also run on phones (pass that phone's serial; `adb reverse` works the same).
- Done when a throwaway flow that runs `launch-clean`, `use-server` (localhost:8003), the seed and `sign-in` as the owner reaches the Dashboard on `emulator-5554`, twice in a row (the second run re-uses the owner).

**U17. Maestro flows for user management**
- Files: `e2e/members-promote.yaml`, `e2e/members-delete.yaml`, `e2e/members-last-owner.yaml`, `e2e/registration-toggle.yaml`, `e2e/member-no-members.yaml`, `e2e/account-delete-self.yaml` (new), `e2e/config.yaml` (append them after `switch-server`, in that order), and the flow table in `smart-home-mobile-app/README.md`.
- Done when:
  - All six flows in section 11 E2E pass on `emulator-5554` against the three test APIs, and the earlier nine flows still pass.
  - The six flows pass again on a second run without recreating the members database.
  - Alert buttons are matched case-insensitively (`(?i)yes, make owner`).
  - Only fake `example.com` data is used.
