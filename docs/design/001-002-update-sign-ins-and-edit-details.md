# Design update to 001 and 002: one sign-in per saved server, and editing my details

Requirements:
- [docs/requirements/001-user-registration.md](../requirements/001-user-registration.md): "Stay signed in to every saved server" and "Remove a saved server" (both added 2026-12-16), and the matching acceptance criteria.
- [docs/requirements/002-user-management.md](../requirements/002-user-management.md): item 8 "Edit my details" (added 2026-12-16), and the matching acceptance criteria.

Also reads: [000 Product goals](../requirements/000-product-goals.md), [003 UI design system](../requirements/003-ui-design-system.md), [requirements README](../requirements/README.md), [design 001](001-user-registration.md), [design 002](002-user-management.md), [design 003](003-ui-design-system.md).
ADRs: [0012 One sign-in per saved server](../adr/0012-one-sign-in-per-saved-server.md) (new), [0013 Editing own details and the home name](../adr/0013-editing-own-details-and-home-name.md) (new), [0006](../adr/0006-server-address-entered-in-app.md) (its "one session at a time" is superseded by 0012), [0001](../adr/0001-opaque-server-side-session-tokens.md), [0004](../adr/0004-phone-stored-as-e164-with-country-allowlist.md), [0007](../adr/0007-multiple-owners-and-last-owner-rule.md), [0009](../adr/0009-theme-tokens-and-preference-storage.md), [0011](../adr/0011-bottom-tabs-inside-the-signed-in-stack.md).
Status: Draft for review. Date: 2026-12-16. Built on WIP commit e52c41f (design 003 tasks V1 to V15 built, tester run not finished).

**Why a separate file and not `004-*.md`.** Design files carry the number of the requirement they implement. These
changes belong to requirements 001 and 002, and the next new requirement will be 004, so a `004-` design now would
collide with it later. Design 001 is already very long, and both changes share the same mobile work (auth store,
Account page), so one update file with one task list is easier to build from than edits spread over two documents.
Designs 001 and 002 carry a short pointer to this file where their old text is superseded.

The requirement 003 section 6a fixes (Soon badge, tab pill, one-line address, removing the design preview) are
designed **in design 003** (section 14, tasks V16 to V19), because 003 is still open and its tester run should cover
them.

---

## 1. Goal and scope

### 1.1 Goal
- The app keeps one sign-in per saved server. Switching to a server with a working sign-in opens its Home at once;
  an ended sign-in opens that server's Login with a message. Logout ends only the current server's sign-in.
- The server page can remove a saved server: confirm, revoke (best effort), forget address and token. Removing the
  server in use returns to the server page.
- Every user edits their own name, email and phone on the Account page. An email change needs the current password.
- Owners rename the home; members see the name and cannot change it. The server enforces it.

### 1.2 Out of scope (from the requirements)
Changing the password, password reset, invitations, audit log, iOS polish. No WebSocket or MQTT: other phones see
renamed homes and changed names at their next `/me` fetch, as in design 002.

### 1.3 What changes where
| Area | Change |
| --- | --- |
| Backend | Two new endpoints: `PATCH /api/v1/me`, `PATCH /api/v1/home`. **No migration** (Alembic head stays `0003_multiple_owners`) |
| Mobile storage | Token per server in the keychain, migration of today's single token (ADR 0012) |
| Mobile state | Auth store: `openServer` replaces `switchToServer`; new `removeServer`; Logout and 401 clear only the current server. Navigator: stacks keyed by the active server |
| Mobile screens | Server page (all modes): Remove per row, saved list also on the no-server page. Account: "Edit" and "Rename". New Edit details screen |
| E2E | `use-server` subflow, `switch-server` rewritten; five new flows |
| Native | **None.** No new npm dependency, no `npx expo run:android` |

---

## 2. Decisions and open questions

| # | Question | Decision (default the developer uses) |
| --- | --- | --- |
| D1 | How does the app know a stored sign-in has ended before showing Home? | It probes `GET /me` with that server's token when the server is opened (ADR 0012). 401 gives Login with a message; no answer gives Home offline (design 001 Q8). |
| D2 | One request for name, email and phone, or one per field? | One `PATCH /me` with only the changed fields, all-or-nothing (ADR 0013). |
| D3 | Is the password needed for name or phone changes? | No, only for a real email change, as the requirement says. |
| D4 | Where is the home renamed? | Account page, "Rename" on the Home row, in a bottom sheet. Separate endpoint `PATCH /home`, owner only. |
| D5 | Where is "Edit my details"? | A new stack screen `EditDetails` opened from an "Edit" link on the Account page (a form with a keyboard fits a screen better than a sheet). |
| D6 | How is "Remove" offered on the server page? | A text button "Remove" in the alert colour at the end of each saved-server row, a sibling of the row (not nested in it), so TalkBack reaches both. |
| D7 | Removing the active server: where does the user land? | The no-server phase. Its server page now lists the remaining saved servers ("Choose a server"); with none left it is the first-run page. |
| Q1 | The server answers an expired session and a deleted account with the same 401 (by design, design 001). What does the switch message say? | One message naming both: "Your sign-in to {name} has ended. It may have expired, or your account may have been removed. Please sign in again." *Confirm wording.* |
| Q2 | Should changing the email sign out the user's other phones? | **No** (ADR 0013): the password is already required. Revisit with password reset. *Confirm.* |
| Q3 | Should the server list show which servers are still signed in ("Signed in" / "Sign-in needed")? | **Not now** (not asked; needs a keychain read per row). Listed under Later. |

---

## 3. Backend (`smart-home-api/`)

### 3.1 Files
```
app/schemas/user.py          + UpdateMeIn
app/schemas/home.py          + HomeUpdateIn
app/services/user_service.py   new: update_me()
app/services/server_service.py + rename_home()
app/api/v1/me.py             + PATCH /me
app/api/v1/home.py           new: PATCH /home
app/api/v1/__init__.py       + home router
tests/api/test_me_update.py  new
tests/api/test_home_rename.py new
```
No model change, no Alembic file, no new setting. Both writes use `MEMBER_ACTIONS_PER_MINUTE` (30 per user per
minute, design 002) through the existing `ActionLimitDep`, and the email change uses the existing per-email
failed-password budget (`LOGIN_FAILS_PER_EMAIL`, 5 per 15 minutes).

### 3.2 `PATCH /api/v1/me` (any signed-in user)
Request `UpdateMeIn` (`extra="forbid"`; every key optional; absent means unchanged):
| Field | Type | Rules (first failure decides the message) |
| --- | --- | --- |
| `name` | str | Trimmed. Empty: "Enter your name." Over 100: "Name must be at most 100 characters." `null`: "Enter your name." |
| `email` | str | Trimmed and lower-cased (same normaliser as register). Not a valid address: "Enter a valid email address." Over 254: "Email must be at most 254 characters." `null`: "Enter a valid email address." |
| `phone` | str or null | Trimmed; `""` and `null` mean **remove the phone**. Otherwise `validate_phone()` with the exact messages of design 001 5.2 ("Choose India (+91) or Singapore (+65).", "Use digits only, without the country code.", "Enter a 10-digit phone number for India." / "Enter an 8-digit phone number for Singapore."). |
| `current_password` | str (1 to 128) | Only read when the email changes (step 5). Never stored, never logged. |

The service tells "absent" from `null` with `model_fields_set`. An empty body `{}` is a no-op and returns 200.

Steps, in order:
1. Auth (401 `not_authenticated`, the global sign-out on the app).
2. Per-user action limit (429 `rate_limited`, `Retry-After`).
3. Body validation (422 `validation_error`, `fields.<name|email|phone|current_password>`).
4. Work out what changes against `auth.user`. `email_changes = "email" in fields_set and body.email != user.email`.
5. If `email_changes`:
   1. `current_password` missing or empty: 422, `fields.current_password` = "Enter your current password to change your email."
   2. `auth_limiter.check_login(user.email)`: 429 when this email already has 5 failures in 15 minutes.
   3. Argon2 verify in a thread. Wrong: `record_login_failure(user.email)`, then 403 `wrong_password` "That password is incorrect."
   4. New email equal to the password (case-insensitive, the register rule): 422, `fields.email` = "Your email must not be the same as your password."
6. One transaction: `UPDATE users SET <changed columns>, updated_at = now WHERE id = :caller`.
   - 0 rows (deleted meanwhile): rollback, 401 `not_authenticated`.
   - `IntegrityError` on `uq_users_email`: rollback, 409 `email_taken` "An account with this email already exists." (same code and message as register).
7. `200 MeOut { user, home }`, built like `GET /me` (role from the auth context, home from `server_settings`).

Notes:
- Sessions are untouched: the caller keeps the same token, and other sessions of this user stay valid (ADR 0013, Q2).
- The household lock is **not** taken: the update is one row with no cross-row rule, and the email rule is the
  unique constraint.
- A correct password does not clear the per-email failure count (same as `/me/delete`).
- `"phone"` absent leaves a stored phone that fails today's allow-list (old dev data) untouched.

Example: `PATCH /api/v1/me` `{"email":"asha.rao@example.com","current_password":"…"}` gives
`200 {"user":{"id":"…","name":"Asha Rao","email":"asha.rao@example.com","phone":"+919876543210","created_at":"…"},"home":{"server_id":"…","name":"Asha's Home","role":"owner"}}`.

Error summary:
| Status | Code | Message | When |
| --- | --- | --- | --- |
| 401 | `not_authenticated` | Please sign in again. | Bad token; user deleted meanwhile |
| 403 | `wrong_password` | That password is incorrect. | Email change with a wrong current password |
| 409 | `email_taken` | An account with this email already exists. | New email used by another account |
| 422 | `validation_error` | Some fields are invalid. | `fields` as above |
| 429 | `rate_limited` | Too many attempts. Try again in a minute. | Action limit, or per-email password failures |
| 503 | `service_unavailable` | Server is busy, try again. | SQLite lock wait over 5 s (existing mapping) |

### 3.3 `PATCH /api/v1/home` (owner)
Request `HomeUpdateIn { name: str }` (`extra="forbid"`): trimmed; empty or `null`: "Enter a name for your home.";
over 100: "Home name must be at most 100 characters."

Steps:
1. 401 (auth). 2. 403 `forbidden` "Only an owner of this home can do this." (`OwnerDep`). 3. 429 (action limit).
4. 422 (body). 5. `server_service.rename_home(db, caller_id, name, now)`:
   - `member_service.lock_household(db)` (first write), then re-read the caller's role.
   - Row gone: 401. Role `member` (stepped down meanwhile): rollback, 403 `forbidden`.
   - `UPDATE server_settings SET home_name = :name, updated_at = now WHERE id = 1`; commit.
6. `200 HomeOut { server_id, name, role: "owner" }`. Same name as before is still 200 (idempotent).

The new name shows in every member's `/me`, `AuthOut.home` at login, and the app's server list cache.
`server-info` still never reveals it.

### 3.4 Router and docs
- `app/api/v1/home.py`: `router = APIRouter(tags=["home"])`, route `PATCH /home`.
- README endpoint table: the two new endpoints, their auth, and "the request body of `PATCH /me` is never logged (it may hold a password)".
- `api_version` stays 1 (additive endpoints). An older server answers `PATCH /me` with 405 and `PATCH /home` with
  404; the app shows its generic error. App and server ship together, so this is only a development situation.

---

## 4. Mobile (`smart-home-mobile-app/`)
No new dependency and no native change; everything reaches the installed dev client through Metro.

### 4.1 Files
```
src/auth/tokenStorage.ts       rewritten: per-server entries, legacy migration, sweep
src/api/client.ts              + explicit `session` option (with an explicit baseUrl only)
src/api/session.ts             new: probeSession(), revokeSession()
src/api/auth.ts                logout() unchanged (active server)
src/api/account.ts             + updateMe()
src/api/home.ts                new: renameHome()
src/api/types.ts               + UpdateMeIn, HomeUpdateIn
src/auth/phoneCountries.ts     + splitPhone()
src/auth/validation.ts         + editDetailsSchema, toUpdateMeRequest(), homeNameSchema
src/account/messages.ts        new: strings of 4.10
src/server/messages.ts         + removal strings, sessionEndedNotice()
src/store/serverStore.ts       saveAndActivate returns dropped ids; + removeServer()
src/store/authStore.ts         bootstrap/signIn/signOut per server; openServer; removeServer
src/store/bootstrap.ts         + legacy migration and sweep after the server list is read
src/navigation/RootNavigator.tsx  stacks keyed by activeServerId; signedIn needs tokenServerId === activeServerId; + EditDetails
src/navigation/types.ts        AppStackParamList + EditDetails
src/screens/ServerScreen.tsx   openServer in every mode; list on the no-server page; Remove
src/screens/AccountScreen.tsx  "Your details" + Edit; Home row + Rename sheet; detail testIDs
src/screens/EditDetailsScreen.tsx  new
```

### 4.2 Token storage (`src/auth/tokenStorage.ts`, ADR 0012)
```
const LEGACY_SERVICE = 'smart-home.session'
const servicePrefix = 'smart-home.session.'           // + lower-case server id
getToken(serverId): Promise<string | null>            // never throws
setToken(serverId, token): Promise<void>              // throws if the keychain refuses
clearToken(serverId): Promise<void>                   // never throws; also clears the legacy entry if it belongs to serverId
migrateLegacySession(savedIds: string[]): Promise<void>  // never throws
sweepOrphanTokens(savedIds: string[]): Promise<void>     // never throws
```
- `getToken`: read `smart-home.session.<id>`. Username must equal the id (case-insensitive) and the password must be
  non-empty; otherwise clear that entry and return null. If there is no entry, fall back to the legacy entry **only
  when** its username equals `id` (covers a failed migration). A read error returns null (signed out, existing rule).
- `migrateLegacySession(savedIds)`: legacy entry missing: done. Username not a UUID or empty password: reset it.
  Username in `savedIds`: if no new entry exists for it, `setToken(id, token)`; reset the legacy entry only after that
  succeeded. Username not in `savedIds`: reset it.
- `sweepOrphanTokens(savedIds)`: `Keychain.getAllGenericPasswordServices()`, then reset every service that starts with
  `servicePrefix` and whose id is not in `savedIds`. Any error is swallowed (dev warning only).
- `getSession`, `setSession`, `clearSession` are removed; their callers move to the functions above.
- Jest: the keychain mock in `jest.setup.js` keeps one entry per service (it already does for the two services in
  use; check) and gains `getAllGenericPasswordServices`.

### 4.3 API client and session helpers
- `RequestOptions` gains `session?: { serverId: string; token: string }`. Rules:
  - `session` is allowed **only together with** an explicit `baseUrl` and `auth: false`; anything else throws (programming guard, like today's `baseUrl` + `auth: true` rule).
  - It sets `Authorization: Bearer <token>` and **never** calls `onUnauthorized` (the request is not about the active session).
- `src/api/session.ts`:
  - `probeSession(baseUrl, serverId, token): Promise<{ kind: 'ok'; me: MeOut } | { kind: 'ended' } | { kind: 'unknown' }>`: `GET /api/v1/me`, timeout 10 s. 200 gives `ok`; `ApiError` 401 gives `ended`; anything else (network, timeout, 5xx, other 4xx) gives `unknown`.
  - `revokeSession(baseUrl, serverId, token): Promise<void>`: `POST /api/v1/auth/logout`, timeout 5 s, never throws.
- Callers use these only right after `checkServer(baseUrl)` answered with the same `serverId` (4.5, 4.6).

### 4.4 Server store
- `saveAndActivate(target): Promise<{ droppedIds: string[] }>`: as today, and returns the ids of other entries it
  removed because they used the same address. The store still never touches tokens; the auth store clears them.
- New `removeServer(serverId): Promise<void>`, through the same write queue: write the list without it
  (`activeServerId` becomes null if it was active), then set state. Throws `ServerStorageError` (E9) and leaves the
  state unchanged on failure. Unknown id: no-op.

### 4.5 Auth store
State is unchanged in shape (`status`, `token`, `tokenServerId`, `notice`). `token` is always the **active**
server's token or null.

- `bootstrap(activeServerId)`: `getToken(activeServerId)`. Token: `signedIn`. None: `signedOut`. It no longer clears
  tokens of other servers.
- `signIn(auth, serverId)`: unchanged rule (drop the token if the active server changed while the request ran), but
  stores with `setToken(serverId, token)`.
- `signOut(notice?)`: set `signedOut`, clear the query cache, `clearToken(tokenServerId)` for the **current** server only.
  Logout (Home and the confirm dialog), every 401 on the active session, and self-delete use it, so all three now
  leave other servers' sign-ins alone.
- `onUnauthorized` and its stale-401 guard: unchanged.
- **`openServer(target): Promise<'same' | 'signedIn' | 'signedOut'>`** replaces `switchToServer`. Used by all three
  server-page modes. A module-level flag rejects a second call while one runs.
  1. `target.serverId === activeServerId`: `saveAndActivate(target)` (address may have changed), return `'same'`.
  2. `assertCanActivate(target)` (E11, nothing changed yet).
  3. `token = await getToken(target.serverId)`; `notice = null`; `me = null`.
  4. If `token`: `probeSession(target.baseUrl, target.serverId, token)`.
     - `ok`: `me = result.me`.
     - `ended`: `await clearToken(target.serverId)`; `token = null`; `notice = { tone: 'info', message: sessionEndedNotice(name) }`, where `name` is the saved `homeName` or `displayAddress(baseUrl)`.
     - `unknown`: keep the token (Home opens offline).
  5. `await queryClient.cancelQueries()`, so a late answer from the old server cannot land in the cache.
  6. `const { droppedIds } = await saveAndActivate(target)`. On E9/E11 rethrow: the user stays where they were, still signed in to the old server.
  7. `droppedIds.forEach(id => void clearToken(id))`.
  8. `queryClient.clear()`. Token: `set({ status: 'signedIn', token, tokenServerId: target.serverId, notice: null })` and, if `me`, seed `['me']` with it and call `setHomeName`. No token: `set({ status: 'signedOut', token: null, tokenServerId: null, notice })`.
  9. Return `'signedIn'` or `'signedOut'`.
  - The old server's session is **not** revoked any more.
  - The probe always goes to the address that just answered `server-info` with `target.serverId` (the server page checks it first), so a token never reaches another machine.
- **`removeServer(serverId): Promise<void>`** (best effort revoke, then forget):
  1. Find the saved entry; none: return. `isActive = serverId === activeServerId`.
  2. Token: active: the in-memory token (if `tokenServerId` matches); otherwise `getToken(serverId)`.
  3. Revoke, all errors ignored, active or not: `checkServer(entry.baseUrl)` with a 5 s timeout; only if it answers with `serverId`, `revokeSession(entry.baseUrl, serverId, token)`. The token never goes to an address that now answers as another server.
  4. `await clearToken(serverId)`.
  5. If active: `await queryClient.cancelQueries()`.
  6. `await useServerStore.getState().removeServer(serverId)`. On failure (E9): if active, sign out locally (`signOut({ message: E9, tone: 'error' })`, the token is already gone) and rethrow; if not active, rethrow (the row stays, its token is gone, so opening it later shows Login).
  7. If active: `set({ status: 'signedOut', token: null, tokenServerId: null, notice: null })`, `queryClient.clear()`. Because the list was written first, `activeServerId` is already null, so the navigator goes straight to the no-server phase (no Login flash).
- `checkServer` gains an optional `timeoutMs` argument (default unchanged 10 s) for step 3.

### 4.6 Start-up (`src/store/bootstrap.ts`)
`serversThenAuth()` becomes: `serverStore.bootstrap()`; `await migrateLegacySession(savedIds)`;
`await authStore.bootstrap(activeServerId)`; then `void sweepOrphanTokens(savedIds)` (not awaited, never blocks the
first screen). Still no network call before the first screen. The existing "servers before token" order test stays.

### 4.7 Navigation (`RootNavigator`)
| Phase | Condition | Change |
| --- | --- | --- |
| booting | either store booting | unchanged |
| noServer | `activeServerId === null` | `ServerSetup` now shows the saved list when it is not empty (4.8) |
| signedOut | server set, `status === 'signedOut'` | AuthStack gets `key={activeServerId}` |
| signedIn | server set, `status === 'signedIn'` **and `tokenServerId === activeServerId`** | AppStack gets `key={activeServerId}`; adds `EditDetails` |
| (transient) | `status === 'signedIn'` and `tokenServerId !== activeServerId` | `SplashScreen` for that render (defensive; `openServer` sets both within one tick) |

- Keying each stack by the server id remounts it when the active server changes, so a switch always lands on that
  server's first screen (Home tab or Login) and nothing from the previous server stays on the stack. The server page
  therefore calls `goBack()` only when `openServer` returns `'same'`; for any other result it does nothing and the
  navigator takes over (the screen's existing `mounted` ref guards its state updates).
- `AppStackParamList` adds `EditDetails: undefined`, header title "Edit details", no tab bar (pushed above `Main`).

### 4.8 Server page (`ServerScreen`, all modes)
- **Saved list** shows in modes `change` and `switch` (as today) and now also in `firstRun` when `servers.length > 0`.
  Heading: "Connect your Smart Home server" with the intro only when the list is empty; otherwise "Choose a server".
- **Choosing a row** (any mode): today's `checkServer(row.baseUrl)` and E10 check, then `openServer(target)`.
  `'same'` gives `goBack()`. Errors E6 to E11 show under the list, as today.
- **Register my server** (any mode): `checkServer(address)`, then `openServer(target)`. (`firstRun` used to call
  `saveAndActivate` directly; it now goes through `openServer` too, so a known server with a stored token opens Home.)
- **Remove**, each saved row:
  - Layout: a `View` row holding the existing `ListRow` (`flex: 1`) and, after it, `PrimaryButton variant="dangerLink"`
    title "Remove", `accessibilityLabel="Remove {name}"`, testID `button-remove-server-{id}`, min 48 × 48. They are
    siblings, so the row stays one button for TalkBack and Remove is its own focus stop.
  - Disabled while any row or the add button is busy.
  - Tap: `Alert` titled "Remove {name}?" with the text "This phone will forget this server and sign you out of it. Your account and everything on the server stay as they are." For the active server it adds " You'll go back to the server list." Buttons "Cancel" and "Yes, remove" (`style: 'destructive'`).
  - Confirm: the row shows the "Checking..." spinner area with the text "Removing...", then `removeServer(id)`.
    - Not active: the row disappears; announce "{name} removed." (`AccessibilityInfo.announceForAccessibility`).
    - Active: the navigator moves to the no-server phase (server page with the remaining servers, or the first-run page). No manual navigation.
    - E9: shown under the list (active case: the app is now on that server's Login with the E9 notice).
- `{name}` everywhere is the row name (`homeName ?? displayAddress`).

### 4.9 Account page and Edit details

**Account (`AccountScreen`)**, changed parts only:
- Above the details group: a row with `SectionHeader` "Your details" and a `link` `PrimaryButton` "Edit"
  (`accessibilityLabel="Edit your details"`, testID `button-edit-details`) that navigates to `EditDetails`. Shown when `me` has data.
- Detail rows get testIDs: `detail-name`, `detail-email`, `detail-phone`, `detail-role`, `detail-home`, `detail-server`.
- **Phone** value: the stored E.164 shown as "{dialCode} {digits}" when `splitPhone` recognises it (for example "+91 9876543210"), otherwise the raw value, or "Not added".
- **Home row**: shown for everyone when the name is set; for owners also when it is null, with the value "Not named yet".
  Owners get a trailing `link` button "Rename" (`accessibilityLabel="Rename home"`, testID `button-rename-home`). The
  row becomes a `View` row (detail text `flex: 1`, button after it) so the button is its own focus stop. Members get no button.
- **Rename sheet** (`BottomSheet`, like the delete sheet): title "Rename your home"; text "Everyone in this home sees the new name."; `TextField` "Home name" (testID `input-home-name`, prefilled, `autoCapitalize="words"`, `maxLength` 100); `PrimaryButton` "Save" (testID `button-save-home-name`, loading while sending); link "Cancel" (testID `button-cancel-rename-home`).
  - Client check with `homeNameSchema` (same messages as the server).
  - Success: `setQueryData(['me'], old => ({ ...old, home: response }))`, `serverStore.setHomeName(activeServerId, response.name)`, close the sheet, announce "Home renamed."
  - 422 `fields.name`: under the field. 403 `forbidden`: invalidate `['me']`, close the sheet, `Alert` "You're no longer an owner of this home." (existing string). 429, network, 5xx: banner in the sheet. 401: global sign-out.
- The danger "Delete my account" stays the only filled button on the page; Edit and Rename are links.

**Edit details (`EditDetailsScreen`, testID `screen-edit-details`)**:
- `FormScrollView`, padding `space.screen`. react-hook-form with `editDetailsSchema`, default values from `me.user`:
  `name`, `email`, `phoneCountry` and `phoneNumber` from `splitPhone(me.user.phone)` (unrecognised or null: `'IN'` and `''`), `currentPassword: ''`.
- Fields (testIDs derived from labels as everywhere):
  - "Name" (`input-name`), `autoComplete="name"`.
  - "Email" (`input-email`), `keyboardType="email-address"`, `autoCapitalize="none"`.
  - "Phone (optional)" (`input-phone-optional`) with `CountryCodeSelect` as `leading`, exactly as on Register (number pad, `maxLength` 15, re-check on country change). Hint: "{10 digits, without +91 | 8 digits, without +65}. Leave blank to remove your number."
  - If the stored phone is not recognised by `splitPhone`: an info line above the field, "Your saved number {phone} can't be shown here. Enter it again, or leave the field blank to keep it." In this case a blank field means "keep" (the phone is simply not sent).
  - "Current password" (`input-current-password`), `secureTextEntry`, `autoComplete="password"`, shown **only while** the typed email (trimmed, lower-cased) differs from `me.user.email`. Hint: "You sign in with your email, so changing it needs your password." Hidden again (and cleared) if the email goes back to the old value.
- `PrimaryButton` "Save changes" (testID `button-save-changes`), the only primary button. Loading while sending; the form is disabled meanwhile.
- Submit: `toUpdateMeRequest(values, me.user)` builds the body with **only changed fields**:
  - `name` if trimmed name differs; `email` if normalised email differs, plus `current_password`;
  - `phone`: the new E.164 (`dialCode + digits`) if it differs from the stored phone; `null` if the field is blank and a recognised phone was stored; not sent otherwise.
  - Empty body: no request, `goBack()`.
- Success: `setQueryData(['me'], response)`, `invalidateQueries(['members'])`, announce "Your details are saved.", `goBack()` to Account. Home's greeting, Settings and Account update from the cache at once.
- Errors:
  | Answer | Shown |
  | --- | --- |
  | 409 `email_taken` | under Email (server message) |
  | 403 `wrong_password` | under Current password (server message) |
  | 422 `fields` | `name` to Name, `email` to Email, `phone` to the phone number, `current_password` to Current password; unknown keys to the banner |
  | 429, 5xx, network | `ErrorBanner` above the button (existing messages) |
  | 401 | global sign-out (Login with "You've been signed out. Please sign in again.") |
  The password field keeps its value after an error and is cleared on success or when the screen closes.

### 4.10 Validation and strings
- `splitPhone(e164: string | null): { country: PhoneCountryIso; digits: string } | null` in `phoneCountries.ts`:
  the first `PHONE_COUNTRIES` entry whose `dialCode` prefixes the value and whose rest is exactly `digits` ASCII
  digits; otherwise null.
- `editDetailsSchema`: `name` and `email` as in `registerSchema`; the phone rules of `registerSchema` (a blank number is
  valid); `currentPassword` required ("Enter your current password to change your email.") only when the email changed
  (a `superRefine` with the original email passed in through a schema factory `makeEditDetailsSchema(originalEmail)`);
  "Your email must not be the same as your password." when they match.
- `homeNameSchema`: trimmed, "Enter a name for your home.", "Home name must be at most 100 characters."
- New strings (exact), in `src/account/messages.ts` and `src/server/messages.ts`:

| Where | Text |
| --- | --- |
| Account | Your details / Edit / Edit your details (label) / Not named yet / Rename / Rename home (label) |
| Edit details | Edit details (header) / Name / Email / Phone (optional) / Current password / Save changes |
| Edit hints | {country hint}. Leave blank to remove your number. / You sign in with your email, so changing it needs your password. / Your saved number {phone} can't be shown here. Enter it again, or leave the field blank to keep it. |
| Edit errors | Enter your current password to change your email. / That password is incorrect. / An account with this email already exists. / Your email must not be the same as your password. |
| Edit success | Your details are saved. |
| Rename sheet | Rename your home / Everyone in this home sees the new name. / Home name / Save / Cancel / Enter a name for your home. / Home name must be at most 100 characters. / Home renamed. |
| Server page | Remove / Remove {name} (label) / Remove {name}? / This phone will forget this server and sign you out of it. Your account and everything on the server stay as they are. / You'll go back to the server list. / Cancel / Yes, remove / Removing... / {name} removed. |
| Login notice (info) | Your sign-in to {name} has ended. It may have expired, or your account may have been removed. Please sign in again. |

### 4.11 Queries and caches
- `['me']`: set from `PATCH /me` and `PATCH /home` answers, and from the probe when opening a server. Still cleared on sign-out and on every server change.
- `['members']`: invalidated after `PATCH /me` (an owner's own name and email appear there).
- Mutations: `useUpdateMe()` and `useRenameHome()` with `useMutation`, pessimistic, one at a time (ref guard against double taps, as on the delete sheet).

---

## 5. Security notes
- **Tokens stay with their server.** Per-server keychain entries; the client attaches a token only to the active
  server that issued it; the explicit-session option exists only for the probe and the revoke of a non-active server,
  and both run only right after that address answered `server-info` with the token's `server_id` (ADR 0012). A saved
  address now owned by another server (E10) never receives the old token.
- (2026-12-17: sessions no longer expire, ADR 0014 and [design 004](004-fingerprint-unlock-and-lasting-sign-in.md); the
  "30 idle days" and "until idle expiry" statements in this file are superseded, and the session-ended notice no longer
  says "expired".)
- **No revoke on switch any more**, so more sessions stay live: each one still expires after 30 idle days (ADR 0001),
  Logout and Remove revoke on the server, and a deleted account's sessions die with it. A lost phone holds a sign-in for
  every saved home; "sign out all devices" and biometric unlock are under Later and should come before cameras.
- **Remove deletes everything local** for that server: the list entry, the keychain entry and its Keystore key. A start-up
  sweep removes any leftover entry.
- **Revoke on remove is best effort.** If the server cannot be reached or answers with another `server_id`, the token is
  deleted locally only, and the server session stays until idle expiry (the same documented limit as an offline Logout).
- **Query cache isolation.** Queries are cancelled and the cache is cleared on every server change, and the stacks
  remount, so one home's data never shows under another.
- **Email change needs the password** (Argon2, before any database check), failures share the per-email login budget,
  and a wrong password is 403 (no sign-out). The duplicate-email answer needs the password first, so it cannot be used to
  list accounts (ADR 0013). Sessions are kept (Q2).
- **Home rename is owner-only** on the server: `OwnerDep` plus a role re-check under the household lock; members get
  403 even when calling the API directly. The app hides the button for members.
- **Rate limits:** both writes count against the per-user action limit (30 per minute); wrong current passwords against
  the per-email limit (5 per 15 minutes). In memory, single process, as before.
- **Logging:** `PATCH /me` bodies (passwords, phone numbers, emails) are never logged; error messages never echo the
  submitted values except the user's own stored phone on their own Edit screen.
- **Input:** `extra="forbid"`; names stored as given and rendered as plain text; phone allow-list unchanged (toll-fraud
  protection, design 001).

---

## 6. Failure cases
| Case | Behaviour |
| --- | --- |
| Switch to a server whose sign-in works | Home of that server, seeded from the probe; no Login |
| Switch to a server whose session expired, was logged out elsewhere, or whose account was deleted | Probe 401: token deleted, that server's Login with "Your sign-in to {name} has ended…" |
| Switch to a signed-in server that is offline or answers 5xx to the probe | Home of that server with the offline state (Q8); the next answer decides |
| Switch while the old server's requests are still running | They are cancelled; late 401s for the old token are ignored (existing guard) |
| Keychain refuses to save the list during a switch (E9) | Error under the list; the user stays on the old server, still signed in |
| Logout on server A | Only A's token is revoked and deleted; B and C stay signed in |
| 401 on the active server during use | Only that server's token is deleted; Login for it with the existing notice |
| Remove a non-active server that is reachable | Session revoked on it, token and entry deleted, row disappears |
| Remove a server that is unreachable, or whose address now answers with another `server_id` | No revoke; token and entry deleted locally; the old session expires after 30 idle days |
| Remove the active server | Revoked (best effort), forgotten; the server page lists the remaining servers (or first-run when none) |
| Remove fails to write the list (E9) | Error under the list. Its token is already deleted, so the server stays saved but needs a sign-in |
| App killed between deleting a token and writing the list | The server stays in the list with no token (Login when opened) |
| App killed between writing the list and deleting a token | The start-up sweep deletes the orphan token |
| Upgrade from the single-token build | The old token is moved to its server's entry; the user stays signed in. If the copy fails, the old entry is read as a fallback and the move is retried at the next start |
| Two saved servers with the same address after an address takeover | The other entry is dropped (existing rule) and its token deleted |
| Edit: blank name, wrong-length phone, invalid email | Client error under the field; if sent anyway, 422 with the same text; nothing changes |
| Edit: email taken | 409 under Email; nothing changes (one transaction) |
| Edit: email change with wrong password | 403 under Current password; counted; 6th try in 15 minutes gives 429 (login for that email too) |
| Edit: name and phone changed, email unchanged | No password asked; one request |
| Edit: user deleted by an owner meanwhile | 401, global sign-out |
| Edit: stored phone in an old format, phone not touched | Phone not sent, kept as it is |
| Rename by a member (direct API call) | 403 `forbidden` |
| Rename by an owner who stepped down on another phone a moment ago | 403 `forbidden` under the lock; the app refreshes `me`, explains, and hides Rename |
| Rename to the same name | 200, nothing visible changes |
| Other members' phones after a rename | The new name shows at their next `/me` (focus, foreground, pull to refresh, or 5 minutes) |
| SQLite busy over 5 s | 503 "Server is busy, try again."; nothing changed |

---

## 7. Test plan headings

### 7.1 Backend (`smart-home-api/tests/`)
1. **`PATCH /me` happy paths** (`tests/api/test_me_update.py`): name only; phone set (IN and SG), phone cleared with `null` and with `""`; email changed with the right password (then login with the new email works and with the old email gives the generic 401); several fields at once; empty body is 200 and changes nothing; response shape equals `GET /me`; the same token still works afterwards; another session of the same user still works.
2. **Validation**: blank and whitespace name, 101-character name, `name: null`; invalid email, 255-character email, `email: null`; every phone case of design 001 test item 11 under `fields.phone`; extra key gives 422; email equal to the password gives 422 on `email`; email change without `current_password` gives 422 on `current_password`; the same email in another case is not a change (no password needed).
3. **Password and limits**: wrong `current_password` gives 403 `wrong_password` and counts; 6th attempt gives 429 and login for that email is limited too; `current_password` sent without an email change is ignored and not counted; the 31st write in a minute gives 429; a validation failure leaves the database unchanged.
4. **Duplicates and races**: email of another account (any case) gives 409 and nothing changes; two users changing to the same new email concurrently: one 200, one 409; user deleted between auth and update gives 401.
5. **`PATCH /home`** (`tests/api/test_home_rename.py`): owner renames (200, `HomeOut`), a member's `/me` and a new login show the new name, `server-info` does not; trimmed; blank, `null` and 101 characters give 422 with the exact messages; member gets 403 even with an invalid body (403 before 422); an owner demoted in a concurrent transaction gets 403 under the lock; `members_version` is bumped; rate limit applies.
6. **No migration**: `alembic check` / `compare_metadata` is empty; head is still `0003_multiple_owners`.
7. **Error format**: every new error matches `{error:{code,message,fields?}}` with the exact messages in 3.2 and 3.3.

### 7.2 Mobile (`smart-home-mobile-app/__tests__/`)
1. `tokenStorage`: per-server set/get/clear; username mismatch and empty token are cleared; legacy entry migrated when its server is saved (new entry written, legacy deleted only after); migration failure keeps the legacy fallback for that id only; legacy for an unsaved server deleted; non-UUID legacy deleted; sweep deletes only `smart-home.session.*` orphans and swallows errors.
2. `client`: `session` option sends the bearer to the explicit address, never calls `onUnauthorized`, and throws without an explicit `baseUrl` or with `auth: true`.
3. `session.ts`: probe maps 200, 401, network, timeout and 500 to `ok`, `ended`, `unknown`; revoke never throws and times out at 5 s.
4. `serverStore`: `saveAndActivate` returns dropped ids; `removeServer` of active and non-active, unknown id no-op, write failure keeps state.
5. `authStore`:
   - bootstrap reads only the active server's token and leaves the others; signIn writes the per-server entry; signOut clears only the current server.
   - `openServer`: same; to a signed-in server (probe ok: signedIn, `['me']` seeded, no Login); probe 401 (token cleared, signedOut with the session-ended notice naming the server); probe unknown (signedIn); no token (signedOut, no notice); E11 before any change; E9 leaves the old server active and signed in; old session **not** revoked (no logout call); queries cancelled before activation; dropped ids' tokens cleared.
   - A → B → C → A with all three tokens stored: three probes, never a signedOut state, each time `tokenServerId === activeServerId`.
   - `removeServer`: non-active reachable (server-info then revoke with that token), non-active with a different `server_id` (no revoke), unreachable (no revoke), active (logout via the normal client, then no-server phase without a signedOut render), E9 paths.
6. `bootstrap`: migration runs after the server list and before the auth bootstrap; the sweep is not awaited; the existing order test still passes.
7. `RootNavigator`: stacks remount when `activeServerId` changes; `signedIn` with a mismatching `tokenServerId` renders the splash; `EditDetails` is registered.
8. `ServerScreen`: list shown on the no-server page when servers exist (heading "Choose a server"); first-run text only when empty; choosing a row and registering call `openServer`; `goBack()` only on `'same'`; Remove: label, testID, confirm texts (active and non-active), Cancel does nothing, success announces and removes the row, E9 shown; Remove and rows disabled while busy.
9. `AccountScreen`: Edit link and testIDs; phone shown as "+91 9876543210"; Home row and Rename for owners (also "Not named yet"), no Rename for members; rename sheet validation, success updates `['me']` and the server list name, 403 path, 422 under the field.
10. `EditDetailsScreen`: prefill (recognised and unrecognised phone, no phone); Current password appears only when the email changes and disappears when it changes back; only changed fields are sent (table-driven tests of `toUpdateMeRequest`); empty diff makes no request; clearing the phone sends `null`; 409, 403, 422 mapping, banner errors; success updates `['me']` and invalidates `['members']`, then goes back.
11. `validation` / `phoneCountries`: `splitPhone` for IN, SG, unknown prefix, wrong length, null; `makeEditDetailsSchema` rules; `homeNameSchema`.
12. Design rules (design 003, 6.2): add Edit details (empty, with errors, with password field), Account with the rename sheet open, and the server page with Remove buttons to `screens.test.tsx`, in both themes (touch targets, one primary, Inter only).

### 7.3 E2E (Maestro, `smart-home-mobile-app/e2e/`)
Shared changes:
- `subflows/use-server.yaml`: after registering `${ADDRESS}` through Change server, wait for either "Server: http://${ADDRESS}" (Login) or the Home marker `Good (morning|afternoon|evening).*`; if Home shows, run `logout.yaml`. So the subflow still ends on Login for `${ADDRESS}`, now that a stored sign-in may open Home directly.
- `subflows/launch-clean.yaml`: unchanged (it logs out of whichever server is active; other servers keep their sign-ins, which later flows must not assume are gone).
- `scripts/members-api.js`: new `MODE: 'act'` with `ACTION` = `delete-member` (needs `OWNER_TOKEN`, `TARGET_ID`) and `ACTION` = `set-home-name` (needs `OWNER_TOKEN`, `NAME`), used to arrange and reset server state.

Flows (all fake `example.com` data, no `clearState`):
1. **`switch-server.yaml`** (rewritten; ports 8000 and 8002): register user A on 8000; Switch, Back keeps Home; register server 8002 (Login, since no sign-in), register user B; **Switch, choose 8000: Home for A ("Connected . http://localhost:8000", "Good …, E2E") with no "Welcome back"**; Switch, choose 8002: Home for B; Logout on B (Login for 8002); Change server, choose 8000: Home for A ("Logout on one server leaves the other signed in").
2. **`switch-three-servers.yaml`** (new; ports 8000, 8002, 8003): seed on 8003 (`members-api.js seed`); register a user on 8000 and on 8002; add 8003 and sign in as the seeded owner (`subflows/sign-in.yaml`); then switch 8000 → 8002 → 8003 → 8000 from the saved list, each time asserting the right "Connected . http://localhost:800x" and `assertNotVisible: 'Welcome back'`.
3. **`session-ended.yaml`** (new; 8003 and 8000): seed member M; sign in as M on 8003; Switch, choose 8000 (Login there after launch-clean); `members-api.js act delete-member` M with the owner's token; Change server, choose 8003: Login for 8003 showing "Your sign-in to .* has ended.*"; signing in as M gives "Email or password is incorrect".
4. **`edit-details.yaml`** (new; 8003): seed member X; sign in as X; Home, Account, Edit: change the name to "E2E Renamed {n}" and save: Account shows it, Home shows "Good …, E2E"; Edit: India, 9 digits shows the length error; Singapore with 8 digits saves, Account shows "+65 81234567"; Edit: clear the number, save, Account shows "Not added"; Edit: email = the owner's email + right password: "An account with this email already exists."; new unique email + wrong password: "That password is incorrect."; + right password: saved. Logout, sign in with the new email: Home.
5. **`rename-home.yaml`** (new; 8003): owner signs in; Account, Rename, "E2E Home Renamed", Save: Account and the Home server card show it; seed a member, log out, sign in as the member: Account shows "E2E Home Renamed" and no `button-rename-home`; a script step with the member's token: `PATCH /home` gives 403. Last step resets the name with `act set-home-name`.
6. **`remove-server.yaml`** (new, run last; ports 8000 and 8002): signed in on both (register users as needed); on Switch server for 8002 active, remove 8000 ("Yes, remove"): its row is gone, Back shows Home for 8002; remove 8002 (active): the first-run page "Connect your Smart Home server" shows; register `localhost:8000` again: **Login** (its sign-in was deleted). The "old session revoked on the server" check stays a tester step (database: the session's `revoked_at` is set).
- `config.yaml` order: … `switch-server`, `switch-three-servers`, `members-promote`, `members-delete`, `members-last-owner`, `registration-toggle`, `member-no-members`, `account-delete-self`, `session-ended`, `edit-details`, `rename-home`, `remove-server`.
- README: the flow table, the new script modes, and the note that sign-ins now persist per server (flows that need a signed-out start use `launch-clean` + `use-server`).

---

## 7a. Later (noticed, not built now)
- Show per saved server whether it is still signed in ("Signed in" / "Sign-in needed") on the server page (Q3).
- "Signed-in devices" and "sign out all devices" per user; biometric unlock of stored tokens (more important now that every saved home keeps a token).
- Notify the old address when the email changes, and revisit session revocation, once email sending exists (ADR 0013).
- Change password (requirement 002 lists it out of scope).
- Unsaved-changes prompt when leaving Edit details with edits.
- Logout dialog text that mentions other servers stay signed in.
- Live updates of names and the home name to other phones through the WebSocket hub.

---

## 8. Task list (developer: one task at a time, in order)
Each task ends with the standard checks green:
- Backend: `ruff check . && mypy app && pytest -q`.
- Mobile: `npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest`.

No task adds a dependency or native code: **no `npx expo run:android`**.

**Order with design 003.** Finish requirement 003 first: tasks V16 to V19 in [design 003 section 14](003-ui-design-system.md), then the 003 tester run. The backend tasks W1 to W3 do not touch the app and may be done in parallel with 003; the mobile tasks W4 onward start after 003 is committed, because they edit the same screens.

### Backend

**W1. `PATCH /api/v1/me`**
- Files: `app/schemas/user.py` (`UpdateMeIn` with the validators and messages of 3.2, reusing the email normaliser and `validate_phone`), `app/services/user_service.py` (new, `update_me`), `app/api/v1/me.py` (route, steps of 3.2), `tests/api/test_me_update.py` (new).
- Done when:
  - Every case in 7.1 items 1 to 4 and 7 passes with the exact codes and messages.
  - The route declares `AuthDep`, then `ActionLimitDep`, then the body; password verification runs in a thread and uses the shared per-email budget.
  - No model change and no Alembic file; `alembic check` is clean.

**W2. `PATCH /api/v1/home`**
- Files: `app/schemas/home.py` (`HomeUpdateIn`), `app/services/server_service.py` (`rename_home` under `lock_household` with the role re-check), `app/api/v1/home.py` (new), `app/api/v1/__init__.py`, `tests/api/test_home_rename.py` (new).
- Done when every case in 7.1 items 5 to 7 passes, including "member gets 403 before 422" and the concurrent step-down case.

**W3. Backend README**
- Files: `smart-home-api/README.md` (endpoint table with both endpoints; "Editing details": email change needs the current password, sessions are kept; bodies of `PATCH /me` are not logged).
- Done when the table matches the routes (`app.routes`) and the checks are green.

### Mobile

**W4. Token per server, legacy migration, sweep**
- Files: `src/auth/tokenStorage.ts` (4.2), `src/store/bootstrap.ts` (4.6), `src/store/authStore.ts` (bootstrap, signIn, signOut per server only; `switchToServer` still compiles against the new storage until W6), `jest.setup.js` (keychain mock per service plus `getAllGenericPasswordServices`), `__tests__/auth/tokenStorage.test.ts`, `__tests__/auth/tokenBinding.test.ts`, `__tests__/auth/authStore.test.ts`, `__tests__/store/storageAndRaces.test.ts` (adapt).
- Done when:
  - 7.2 items 1 and 6, and the bootstrap/signIn/signOut parts of item 5, pass.
  - Manual on the phone with the current build installed and signed in: after reloading Metro with this task, the app opens on Home with **no Login page** (migration), and a second reload still does.

**W5. Client session option and session helpers**
- Files: `src/api/client.ts`, `src/api/session.ts` (new), `src/server/checkServer.ts` (optional `timeoutMs`), `__tests__/api/client.test.ts`, `__tests__/api/session.test.ts` (new).
- Done when 7.2 items 2 and 3 pass and the existing client tests pass unchanged.

**W6. `openServer`, `removeServer`, server store and navigator**
- Files: `src/store/serverStore.ts` (4.4), `src/store/authStore.ts` (4.5; delete `switchToServer`), `src/server/messages.ts` (`sessionEndedNotice`, removal strings), `src/navigation/RootNavigator.tsx` and `types.ts` (4.7, keyed stacks, phase invariant; `EditDetails` route with a placeholder until W9), `__tests__/store/serverStore.test.ts`, `__tests__/auth/authStore.test.ts`, `__tests__/navigation/RootNavigator.test.tsx`.
- Done when 7.2 items 4, 5 and 7 pass, including the A → B → C → A test and "no logout call on switch".

**W7. Server page: open and remove**
- Files: `src/screens/ServerScreen.tsx` (4.8), `__tests__/screens/ServerScreen.test.tsx`, `__tests__/screens/ServerScreenIntegration.test.tsx`, `__tests__/designRules/screens.test.tsx` (server page with Remove).
- Done when:
  - 7.2 item 8 passes; the existing ServerScreen tests pass, updated only where `switchToServer` became `openServer`.
  - Manual with two local APIs (8000, 8002): switching back and forth needs no sign-in; Logout on one leaves the other signed in; removing the non-active one and then the active one behaves as in 4.8.

**W8. API layer and validation for editing**
- Files: `src/api/types.ts`, `src/api/account.ts` (`updateMe`, `useUpdateMe`), `src/api/home.ts` (new: `renameHome`, `useRenameHome`), `src/auth/phoneCountries.ts` (`splitPhone`), `src/auth/validation.ts` (`makeEditDetailsSchema`, `toUpdateMeRequest`, `homeNameSchema`), `src/account/messages.ts` (new, 4.10), `__tests__/auth/validation.test.ts`, `__tests__/api/account.test.ts` (new).
- Done when 7.2 item 11 and the `toUpdateMeRequest` table tests pass, and request paths, methods and bodies match 3.2 and 3.3.

**W9. Edit details screen**
- Files: `src/screens/EditDetailsScreen.tsx` (new, 4.9), `src/navigation/RootNavigator.tsx` (real component), `__tests__/screens/EditDetailsScreen.test.tsx` (new), `__tests__/designRules/screens.test.tsx` (Edit details states).
- Done when 7.2 item 10 passes and, manually against a local API with W1: changing the name shows on Account and Home at once; an email change asks for the password and a wrong one shows the error.

**W10. Account page: Edit link, phone format, Rename**
- Files: `src/screens/AccountScreen.tsx` (4.9), `__tests__/screens/AccountScreen.test.tsx`, `__tests__/screens/UserManagementAdversarial.test.tsx` (if affected), `__tests__/designRules/screens.test.tsx` (rename sheet open).
- Done when 7.2 items 9 and 12 pass, the existing Account tests (delete sheet, last owner) still pass, and manually an owner's rename shows on the Home server card at once while a member sees no Rename.

**W11. Maestro flows and README**
- Files: `e2e/subflows/use-server.yaml`, `e2e/scripts/members-api.js` (`act` mode), `e2e/switch-server.yaml` (rewritten), `e2e/switch-three-servers.yaml`, `e2e/session-ended.yaml`, `e2e/edit-details.yaml`, `e2e/rename-home.yaml`, `e2e/remove-server.yaml` (new), `e2e/config.yaml` (order in 7.3), `smart-home-mobile-app/README.md`.
- Done when all flows in `config.yaml` pass on `emulator-5554` against the three test APIs (8000, 8002, 8003 with a fresh members database), and the 8003 flows pass a second run without recreating that database.
