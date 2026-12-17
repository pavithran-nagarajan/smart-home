# Design 001: Registration, login and dashboard (stage 1)

Requirement: [docs/requirements/001-user-registration.md](../requirements/001-user-registration.md)
Also reads: [000 Product goals](../requirements/000-product-goals.md), [requirements README (standing decisions)](../requirements/README.md)
ADRs: [0001 Opaque session tokens](../adr/0001-opaque-server-side-session-tokens.md), [0002 SQLite WAL + async SQLAlchemy](../adr/0002-sqlite-wal-async-sqlalchemy.md), [0003 Home membership and registration policy](../adr/0003-home-membership-and-registration-policy.md) (partly superseded by 0005), [0004 Phone as E.164 with a country allow-list](../adr/0004-phone-stored-as-e164-with-country-allowlist.md), [0005 One server is one home](../adr/0005-one-server-is-one-home.md), [0006 Server address entered in the app](../adr/0006-server-address-entered-in-app.md)
Status: Draft for review. Date: 2026-12-12. Updated 2026-12-13 for the phone change in the requirement (country-code dropdown plus a digits-only number). See Q4, Q12 to Q15, sections 5.2, 8, 9, 10 and 11, and tasks T21 to T25.
**Updated 2026-12-17:** requirement 004 makes sign-ins never expire ([design 004](004-fingerprint-unlock-and-lasting-sign-in.md), ADR 0014). Q5, the `SESSION_IDLE_DAYS`/`SESSION_MAX_DAYS` settings, the expiry steps 3 and 4 of the auth dependency, `sessions.expires_at NOT NULL`, the "until idle expiry" failure rows, test item 6 and T7's expiry checks below are superseded by it: `expires_at` is NULL (never expires), `AuthOut.expires_at` is always null, and only `last_used_at` is touched.
**Updated 2026-12-16:** the requirement now keeps one sign-in per saved server and lets the user remove a saved server. This reverses Q18 and the "only one token" rules in 8.2, 8.3 and 8.4. The new design is in [001-002-update-sign-ins-and-edit-details.md](001-002-update-sign-ins-and-edit-details.md) (ADR 0012); text it replaces here is marked **Superseded (2026-12-16)**.
Updated again 2026-12-13 for the **product-model change** (server setup in the app, one server is one home, no homes table). See Q16 to Q18, sections 1, 3, 5 (common rules, shared schemas, 5.1a, 5.2, 5.3, 5.5, 5.6), 7, 8.1 to 8.6, 9, 10, 11, 12, and tasks T26 to T39. Text replaced by this change is marked **Superseded (2026-12-13)** and kept so the history of built tasks T1 to T25 still reads correctly.

---

## 1. Goal
A user can create an account, sign in, and land on a dashboard. The dashboard shows a welcome line, their home's name, and three "Coming soon" cards. The user stays signed in across app restarts and can log out, and logging out revokes the token on the server.

This stage also scaffolds both projects, `smart-home-api/` and `smart-home-mobile-app/`, so that later stages (Frigate, alerts, streaming) only add modules.

**Product-model change (2026-12-13).** The app is a product anyone downloads. Each household runs its own server, and there is no central server.
- On first open the app asks for the server address. "Register my server" checks that the address answers as a Smart Home server, then saves it on the device. Every API call goes to the saved (active) server; the app has no built-in address.
- After the server is registered the app shows Login (with the link to Register).
- The Dashboard shows which server the user is connected to and has a "Switch server" option. It opens the server page (pick a saved server or register a new one), then the Login page for that server.
- One server is one home. The server has no `homes` table; household members (owner or member) belong to the server directly (ADR 0005).

### Out of scope (from the requirement)
Cameras, Frigate, live video, sensors, alerts, push/email/SMS, password reset by email, iOS build. No WebSocket or MQTT in this stage. Also out of scope (2026-12-13): the license check against the vendor's server, and any central server that manages users' servers. Nothing in this design blocks the license check (see section 12).

---

## 2. Assumptions and open questions
These decisions were made where the requirement is silent. Each one should be confirmed by the user.

| # | Question | Decision taken in this design |
| --- | --- | --- |
| Q1 | Where does "the home's name" come from? The form has no home field. | **Changed 2026-12-13 (ADR 0005).** There is no homes table. The name lives in the one-row `server_settings.home_name`. The first user to register (the owner) sets it to `"<first word of name>'s Home"`; later registrations do not change it. An upgraded database keeps the owner's existing home name. Renaming is a later feature. *(Superseded text: "Registration auto-creates one home named ...", ADR 0003.)* |
| Q2 | Should anyone who can reach the API be able to register? | **Confirmed by user 2026-12-13.** Yes by default. `REGISTRATION_ENABLED=false` turns registration off once the household is set up. Registration does not close automatically after the first user. (ADR 0003) |
| Q3 | Password rules? | Length 8 to 128 characters, no composition rules (NIST 800-63B style). Must not be the same as the email. Confirm password is checked on the client only. |
| Q4 | Phone format? | **Changed by the requirement 2026-12-13.** The phone is optional and entered as two fields: a country-code dropdown with exactly two options, **India (+91)** then **Singapore (+65)**, and a digits-only number. The number must be 10 digits for India and 8 for Singapore. The app joins the two into one E.164 string (`+919876543210`, `+6581234567`) and sends it as the existing `phone` field. The server accepts only those two dial codes, each with its exact length (ADR 0004). The phone is not verified in this stage; it is only stored for later SMS alerts. |
| Q5 | How long does "stay signed in" last? | **Superseded (2026-12-17) by requirement 004: for good, until Logout, Remove server or account deletion (ADR 0014).** Old decision: 30 days of inactivity, sliding, with a 180-day absolute cap, after which the user must log in again. (ADR 0001) |
| Q6 | The "email already in use" error tells someone that an account exists for that email. | Accepted, because the acceptance criteria ask for it. It is mitigated by rate limiting and the registration flag. |
| Q7 | Secure token storage library? | `react-native-keychain`, following the standing developer rules. It is wrapped in `src/auth/tokenStorage.ts` so it can be swapped for `expo-secure-store` if keychain causes build trouble. |
| Q8 | What does the dashboard do when the home server is unreachable but a token exists? | It still opens the dashboard (acceptance: "goes straight to the dashboard") and shows a "Can't reach your home server" banner with a Retry button. Only a 401 sends the user back to Login. |
| Q9 | Python tooling? | **Confirmed by user 2026-12-13.** Python 3.14 (the version installed on the home machine). Standard-library `venv` + `pip` with `pyproject.toml` (dev tools in a `dev` optional-dependency group); uv is not installed. Lint with `ruff`, type-check with `mypy --strict` on `app/`. |
| Q10 | Expo SDK version? | Latest stable Expo SDK at scaffold time, TypeScript template, with `expo-dev-client` (dev builds, not Expo Go). The version is pinned in `package.json` once chosen. |
| Q12 | Which country is selected when the Register screen opens? | **Confirmed by user 2026-12-13.** **India (+91)**. It is first in the list and matches the previous "+91..." hint. The dropdown always has a value and never shows "none". |
| Q13 | What happens to the country when the number is left blank? | **Confirmed by user 2026-12-13.** The country is ignored. A blank number (empty or only spaces) means no phone: the app leaves `phone` out of the request and the server stores null. Nothing is checked about the country in that case. |
| Q14 | Digit rules beyond length (for example, Indian mobiles start with 6 to 9, Singapore numbers with 3, 6, 8 or 9)? | **Confirmed by user 2026-12-13: not added.** Only what the user asked for is enforced: ASCII digits 0 to 9 only, and the exact length for the country. A leading 0 counts as a digit, so `09876543210` (11 digits) fails the India length check. Leading-digit rules can be added later; it would be a one-line change on each side. |
| Q15 | Spaces, dashes or a pasted "+91" inside the number field? | Leading and trailing spaces are trimmed. Anything else that is not a digit (inner spaces, `-`, `+`, brackets) shows the error "Use digits only, without the country code." The app does not silently remove characters, so the user sees exactly the number that is saved. The input uses the `number-pad` keyboard, so in practice only pasting can produce non-digits. |
| Q16 | (2026-12-13) Which server addresses may use plain `http://`? | **Confirmed by user 2026-12-13.** Decision: `https://` always works; `http://` only for home-network hosts (private IPv4 10/8, 172.16/12, 192.168/16, loopback, link-local, IPv6 ULA and link-local, `localhost`, `*.local`) and Tailscale (100.64.0.0/10, `*.ts.net`). The same rule applies in dev and release builds. Release builds need cleartext switched on app-wide by a small local config plugin and a native rebuild (T39), because Android cannot limit cleartext to IP ranges (ADR 0006). The alternative, https only, would force every household to set up certificates even on their own Wi-Fi. |
| Q17 | (2026-12-13) Who may register on a server, now that a new account joins **this** home? | **Confirmed by user 2026-12-13.** Decision for stage 1: keep Q2 as confirmed (open while `REGISTRATION_ENABLED=true`). The first account on a server becomes `owner`; every later account becomes `member` of the same home. In stage 1 a member sees nothing private, but from the camera stage on a member would see the cameras. So: (a) the README tells the owner to register on the home Wi-Fi before turning on the tunnel, and to set `REGISTRATION_ENABLED=false` once the family is registered; (b) "owner approves new members" is listed under Later and must be decided before the camera stage. |
| Q18 | (2026-12-13) Does switching back to a server you used before need a new sign-in? | **Superseded (2026-12-16) by the requirement change: no; one sign-in is kept per saved server (ADR 0012, [update design](001-002-update-sign-ins-and-edit-details.md)).** Old decision, confirmed by user 2026-12-13: yes, as the requirement describes ("server page, then Login"). The app keeps a token only for the active server; switching revokes the old session (best effort) and deletes its token. Choosing the server you are already connected to just closes the server page. Keeping one token per server (instant switching, no re-login) is listed under Later. |

Decisions for the product-model change that do not need the user (2026-12-13; reasons in the sections named):
- The address check is a new unauthenticated `GET /api/v1/server-info` with a product marker, an API version and a `server_id`. `/health` stays a plain liveness probe (5.1a).
- `server_id` is a random UUID per installation, stored in `server_settings`. It lets the app recognise one server under two addresses, and a later license check can bind to it (5.1a, 7, ADR 0005).
- The home name is **not** in the unauthenticated answer; it comes from `/me` after sign-in (5.1a, 9).
- Household roles stay in a `home_members` table keyed by `user_id` only, with at most one owner (7, ADR 0005).
- Saved servers live in `react-native-keychain` as one JSON record, so there is no new native module (8.2, ADR 0006).
- The Login page shows the active server with a "Change server" link, so a user who registered the wrong (but working) server is never stuck (8.4).
---

## 3. Architecture for this stage

Updated 2026-12-13: the app now holds a list of servers and talks to the active one. Each server is one home.
```
Android app (Expo build, no built-in server address)
   |  saved servers + active server (keychain), token tagged with its server_id
   |  HTTPS (or http on a home network / tailnet, ADR 0006), Authorization: Bearer <opaque token>
   v
Home Wi-Fi, or tunnel (Tailscale / Cloudflare) -- no open router ports
   v
Uvicorn -> FastAPI (smart-home-api)          one server = one home (ADR 0005)
   |-- /health                    liveness only
   |-- /api/v1/server-info        (new) product marker, api_version, server_id; no auth
   |-- /api/v1/auth/*             register, login, logout
   |-- /api/v1/me                 user + this home (name, role)
   |-- /api/v1/homes/{home_id}    REMOVED 2026-12-13
   v
SQLAlchemy 2 async + aiosqlite -> data/smart_home.db (WAL)
   tables: users, home_members (no home_id), sessions, server_settings (one row)
```
There is one API process and no worker in this stage. The rate limiter is in memory, which is fine for a single process. A second household runs a second server; the servers never talk to each other, and there is no central server.

---

## 4. Backend scaffold (`smart-home-api/`)

```
smart-home-api/
  pyproject.toml           # deps + ruff + mypy + pytest config
  .venv/  (local virtualenv, git-ignored)
  .env.example             # every setting, no real secrets
  .gitignore               # .env, data/, .venv, __pycache__
  README.md                # setup, run, migrate, test
  alembic.ini
  alembic/
    env.py                 # async template, render_as_batch=True, imports app.models
    versions/0001_initial_auth.py
  app/
    main.py                # create_app(): routers, exception handlers, CORS off
    core/
      config.py            # Settings (pydantic-settings), reads env / .env
      security.py          # hash/verify password (pwdlib argon2), token gen + sha256
      errors.py            # AppError + handlers -> uniform error body
      rate_limit.py        # in-memory sliding-window limiter
      phone.py             # phone country allow-list + validate_phone() (added 2026-12-13, T21)
    db/
      base.py              # DeclarativeBase, naming convention, UTCDateTime type
      session.py           # async engine, pragmas listener, get_db dependency
    models/
      user.py  home.py  session.py   (+ __init__.py importing all)
      # 2026-12-13: home.py keeps only HomeMember (no Home); new server_settings.py
    schemas/
      auth.py  user.py  home.py  common.py
      # 2026-12-13: new server.py (ServerInfoOut)
    services/
      auth_service.py      # register, login, logout, resolve session
      server_service.py    # (2026-12-13) load server_settings at start-up, set home name
    api/
      deps.py              # get_current_session, get_current_user, get_home_membership
                           # 2026-12-13: get_home_membership removed; auth context carries the role
      health.py
      v1/
        __init__.py        # api_router with prefix /api/v1
        auth.py  me.py  homes.py
        # 2026-12-13: homes.py deleted; new server_info.py
  tests/
    conftest.py            # temp SQLite file per test, migrated with Alembic, httpx AsyncClient
    ...
```

### Dependencies
- Runtime: `fastapi`, `uvicorn[standard]`, `pydantic>=2`, `pydantic-settings`, `email-validator`, `sqlalchemy[asyncio]>=2`, `aiosqlite`, `alembic`, `pwdlib[argon2]`.
- Dev: `pytest`, `pytest-asyncio` (or `anyio`), `httpx`, `ruff`, `mypy`, `pytest-cov`.

### Settings (environment variables, documented in `.env.example`)
| Name | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `development` | `development` / `production` / `test` |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/smart_home.db` | The `data/` dir is created on start-up if missing |
| `REGISTRATION_ENABLED` | `true` | ADR 0003 |
| `SESSION_IDLE_DAYS` | `30` | ADR 0001 |
| `SESSION_MAX_DAYS` | `180` | ADR 0001 |
| `SESSION_TOUCH_INTERVAL_MINUTES` | `60` | Throttles `last_used_at` writes |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `20` | Per client IP, across register, login and logout |
| `LOGIN_FAILS_PER_EMAIL` | `5` | Failed logins allowed per email per 15 minutes before 429 |
| `TRUST_PROXY_HEADERS` | `false` | If true, take the client IP from `CF-Connecting-IP` / `X-Forwarded-For` (only behind Cloudflare Tunnel) |
| `LOG_LEVEL` | `INFO` | |

Stage 1 has no secret keys, because tokens are random and stored hashed. Later secrets (stream signing key, FCM, Twilio) will be added here as environment variables only.

### Run
- `python -m venv .venv`, activate it, then `pip install -e ".[dev]"`
- `alembic upgrade head`
- `uvicorn app.main:app --host 0.0.0.0 --port 8000`

Production binds to localhost or the tailnet interface only. The tunnel provides HTTPS.

---

## 5. API endpoints

### Common rules
- JSON only. Every request and response body is a Pydantic v2 model.
- Authentication uses `Authorization: Bearer <token>`. Every endpoint except `/health`, `/api/v1/server-info` (added 2026-12-13), `/api/v1/auth/register` and `/api/v1/auth/login` requires a valid session.
- **Superseded (2026-12-13):** ~~Home-scoped endpoints take `home_id` in the path and use the `get_home_membership` dependency. A home the caller is not a member of returns 404 `not_found`.~~
- **Access rule (2026-12-13, ADR 0005).** One server is one home, so no path carries a `home_id`. A request is authorised when its session is valid **and** its user has a `home_members` row. The auth dependency checks both in one query, so every protected endpoint gets the check for free. A user without a row gets the same 401 `not_authenticated` as a bad token. Owner-only endpoints (none in stage 1) will add a `require_owner` dependency that returns 403 `forbidden` "Only the home owner can do this."
- Uniform error body. FastAPI's default 422 format is replaced by a custom handler:
  ```json
  { "error": { "code": "validation_error", "message": "Some fields are invalid.", "fields": { "email": "Enter a valid email address." } } }
  ```
  `fields` appears only on `validation_error`. The `message` is safe to show to users.
- All timestamps are ISO-8601 UTC with an offset, for example `2026-12-12T10:00:00Z`. IDs are UUID strings.
- `401` responses include `WWW-Authenticate: Bearer`.
- Emails are normalised before any lookup or storage: trimmed and lower-cased.

### Shared schemas
```
UserOut   { id: uuid, name: str, email: str, phone: str | null, created_at: datetime }
HomeOut   { server_id: uuid, name: str | null, role: "owner" | "member" }      # changed 2026-12-13
AuthOut   { access_token: str, token_type: "bearer", expires_at: datetime, user: UserOut, home: HomeOut }
ServerInfoOut { product: "smart-home-server", api_version: int, server_id: uuid }  # new 2026-12-13
```
- **Changed 2026-12-13 (breaking).** `HomeOut` describes *this server's* home: `server_id` (from `server_settings`), `name` (`server_settings.home_name`, null only on a server where nobody has registered yet, which cannot happen for a signed-in caller in practice) and the caller's `role`. The old `HomeOut.id` (a `homes.id`) is gone. *Superseded:* ~~`HomeOut { id: uuid, name: str, role }`~~.
- The mobile types in `src/api/types.ts` change the same way (T30).

### 5.1 `GET /health`
- No auth. Returns 200 `{ "status": "ok" }`. It does not touch secrets and does not expose the version or DB path.
- Unchanged on 2026-12-13. It stays a liveness probe for scripts and monitors. The app does **not** use it to recognise a server; it uses 5.1a.

### 5.1a `GET /api/v1/server-info` (new 2026-12-13)
The "health check" behind the app's **Register my server** button.
- No auth, no request body. It does not touch the database per request: the values are loaded once at start-up (`server_service.load_server_settings`) and kept on `app.state`.
- Response `200` `ServerInfoOut`:
  ```json
  { "product": "smart-home-server", "api_version": 1, "server_id": "5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10" }
  ```
  - `product`: the fixed marker `"smart-home-server"`. The app treats any other value, a missing field, a non-JSON body or a non-200 status as "not a Smart Home server".
  - `api_version`: the major version of `/api/v1`, the integer `1`. It changes only when the app must be updated to talk to the server. The app accepts the versions it knows (stage 1: exactly `1`).
  - `server_id`: the installation's UUID from `server_settings`. Stable across restarts and address changes.
- Why a new endpoint instead of extending `/health`:
  - It lives under `/api/v1`, so an answer also proves the v1 API is mounted at that address (a reverse proxy with a path prefix, or an unrelated service on that port, fails cleanly).
  - `/health` keeps its promise not to expose identity or version, and monitors keep working.
  - Later stages add fields here without touching `/health`, for example the license state (section 12).
- What it deliberately does **not** return: the home name, the owner's name, the server software version, whether registration is open, or the user count. Anyone who can reach the address can call this endpoint, so it reveals nothing about the household (section 9).
- Rate limiting: not limited. It is a constant in-memory answer, cheaper than the limiter itself.
- Response headers: `Cache-Control: no-store`, so a proxy never serves one server's id for another.

### 5.2 `POST /api/v1/auth/register`
Request `RegisterIn`:
| Field | Type | Rules |
| --- | --- | --- |
| `name` | str | Trimmed, 1 to 100 characters |
| `email` | EmailStr | Up to 254 characters, normalised |
| `phone` | str or null | Optional. Leading and trailing whitespace is trimmed, and an empty string is treated as null. If present it must be E.164 for an allowed country; see "Phone rules" below (changed 2026-12-13) |
| `password` | str | 8 to 128 characters, not equal to the email (case-insensitive) |

Note: `confirm_password` is not sent. The app checks it.

#### Phone rules (changed 2026-12-13, ADR 0004)
- **Shape decision.** The request keeps one `phone` field holding E.164, for example `+919876543210` or `+6581234567`. It is not split into separate country and number fields. Reasons:
  - The request and response contracts stay the same.
  - The existing `users.phone String(20)` column fits, so there is no migration.
  - E.164 is the format the later SMS providers need.
  - The country dropdown is a UI concern. The app joins the dial code and the digits before sending.
- **Allow-list.** The server keeps it in code, in `app/core/phone.py`. The table is ordered by country name, and the app has the same table:

  | Country | ISO | Dial code | National digits |
  | --- | --- | --- | --- |
  | India | IN | `+91` | exactly 10 |
  | Singapore | SG | `+65` | exactly 8 |
- **Validation order** (after trimming, with empty treated as null). The first failing check decides the message:
  1. The value must start with `+91` or `+65`. Otherwise the error is **"Choose India (+91) or Singapore (+65)."** This also covers a missing `+` and every other country code.
  2. The rest must be ASCII digits `[0-9]` only. Use a regex, not `str.isdigit()`, which also accepts non-ASCII digits. Otherwise the error is **"Use digits only, without the country code."**
  3. The rest must have exactly the country's length. Otherwise the error is **"Enter a 10-digit phone number for India."** or **"Enter an 8-digit phone number for Singapore."**
- No leading-digit rules are applied (Q14). The value is stored exactly as validated.
- Errors use the normal 422 body, always under the `phone` key: `{"error":{"code":"validation_error","message":"Some fields are invalid.","fields":{"phone":"Enter a 10-digit phone number for India."}}}`.
- The app uses the same digit and length messages, word for word. So a client-side error and a server-side error look the same to the user.
- **Response.** Unchanged and backward compatible: `UserOut.phone` is still `str | null` in E.164. The app does not need to split it in stage 1, because nothing displays the phone yet.
- **Storage.** No schema change and no new Alembic migration. `0001_initial_auth` stays untouched. Rows saved under the old generic E.164 rule are not rewritten (development data only, ADR 0004).

Responses:
- **Superseded (2026-12-13):** ~~`201` `AuthOut`. In one transaction the server creates the user, the home (named per Q1), the owner membership and a session.~~
- `201` `AuthOut` (changed 2026-12-13, ADR 0005). In one transaction the server creates the user, the user's `home_members` row and a session. The user is signed in straight away.
  - Role: `owner` if the server has no owner yet, otherwise `member`. The check is "does an owner row exist", not "is this the first user", so a server whose owner was deleted gets a new owner from the next registration.
  - Race between two first registrations: the partial unique index `ux_home_members_single_owner` (section 7) lets only one `owner` row exist. The service inserts the membership inside a savepoint (`begin_nested`); if the owner insert hits that index, it retries once as `member` in the same transaction. A duplicate email is still detected on the user insert, before the membership, so the two `IntegrityError`s cannot be confused.
  - When the new user is the owner and `server_settings.home_name` is null, the same transaction sets `home_name = "<first word of name>'s Home"` (Q1). `HomeOut` is always built from the `server_settings` row read in the request (one primary-key read), so there is no cache to refresh. Only `server-info` uses the start-up copy, and `server_id` never changes while the server runs.
  - `home` in the response is this server's `HomeOut` with the new user's role.
- `409` `email_taken`, message "An account with this email already exists." The uniqueness check relies on the DB unique constraint, and an `IntegrityError` is caught. Do not depend on a pre-check alone, because two registrations can race.
- `403` `registration_disabled`, message "Registration is turned off on this home server."
- `422` `validation_error` with `fields`.
- `429` `rate_limited`, message "Too many attempts. Try again in a minute.", with a `Retry-After` header.

### 5.3 `POST /api/v1/auth/login`
Request `LoginIn`: `{ email: EmailStr, password: str (1 to 128) }`
- `200` `AuthOut`. A new session is created for each login. Existing sessions on other devices stay valid.
- (2026-12-13) `home` is this server's `HomeOut` with the user's role from `home_members`. A user with correct credentials but **no** `home_members` row (access removed) gets the same 401 "Email or password is incorrect", so the response does not reveal that the account exists.
- `401` `invalid_credentials`, message exactly **"Email or password is incorrect"**. The same response is returned for unknown email, wrong password and inactive user. When the email is unknown, the server still runs one Argon2 verify against a fixed dummy hash so response times match.
- `422`, `429` as above. After `LOGIN_FAILS_PER_EMAIL` failures for one email within 15 minutes, the server returns 429 even if the password is correct. There is no permanent lockout.
- If the stored hash needs a rehash (`pwdlib` `verify_and_update`), the new hash is saved on successful login.

### 5.4 `POST /api/v1/auth/logout`
- Auth required. Sets `revoked_at = now` on the session that owns the presented token.
- Returns `204`. Calling it with an already revoked or unknown token returns `401`. The app ignores that 401 and clears local state anyway.

### 5.5 `GET /api/v1/me`
- **Superseded (2026-12-13):** ~~Returns `200` `MeOut { user: UserOut, homes: HomeOut[] }`. In stage 1, `homes` always has exactly one item. The home name comes from `homes[0].name`.~~
- Auth required. Returns `200` `MeOut { user: UserOut, home: HomeOut }` (changed 2026-12-13). `home` is this server's home with the caller's role.
- The dashboard uses this single call: the welcome line comes from `user.name` and the home name from `home.name`. The app also copies `home.name` into its saved-server entry so the server list can show it (8.2).

### 5.6 `GET /api/v1/homes/{home_id}`: removed (2026-12-13)
- **Superseded:** ~~Auth required and membership required. Returns `200` `HomeOut`, or `404` `not_found` if the home does not exist or the caller is not a member. Reference implementation of the home-ownership pattern.~~
- The route, `app/api/v1/homes.py`, `get_home_membership` and `HomeAccess` are deleted (T27). After removal the path returns the uniform 404 `not_found` body like any unknown path.
- The reference pattern for later camera and sensor endpoints is now the auth dependency itself (membership is part of it) plus `require_owner` for owner-only actions. The "isolation test" becomes: a user whose `home_members` row is deleted is rejected on `/me` with 401, and a valid user of server A has no way to address anything on server B (different process, different DB).

### Authentication dependency (`app/api/deps.py`)
`get_current_session`:
1. Parse the bearer token. If it is missing or malformed, return 401 `not_authenticated`.
2. Compute the SHA-256 of the token and select the session joined to its user by `token_hash`. (2026-12-13) The same query inner-joins `home_members` on `user_id` and returns the role.
3. Reject the request with 401 `not_authenticated` if the session is missing, `revoked_at` is set, `expires_at <= now`, or `user.is_active` is false. (2026-12-13) Also reject it when the user has no `home_members` row.
4. If `now - last_used_at >= SESSION_TOUCH_INTERVAL_MINUTES`, set `last_used_at = now` and `expires_at = min(now + SESSION_IDLE_DAYS, created_at + SESSION_MAX_DAYS)`.
5. Return the session, its user and (2026-12-13) the role, as `AuthContext(session, user, role)`.

Every 401 uses the same message, "Please sign in again.", so the client cannot tell why a token was rejected.

---

## 6. WebSocket / MQTT
Not used in this stage. The WebSocket hub will reuse the session token for auth (ADR 0001) when it is added.

---

## 7. Database schema

All tables use the portable types from ADR 0002. `created_at` and `updated_at` are `UTCDateTime`, NOT NULL, and set by the application.

### `users`
| Column | Type | Constraints |
| --- | --- | --- |
| id | Uuid | PK |
| name | String(100) | NOT NULL |
| email | String(254) | NOT NULL, UNIQUE (`uq_users_email`), stored normalised |
| phone | String(20) | NULL. E.164 for an allowed country (`+91` with 10 digits or `+65` with 8 digits, which is 13 or 11 characters). Enforced by the API, not by a DB CHECK, so adding a country needs no migration |
| password_hash | String(255) | NOT NULL |
| is_active | Boolean | NOT NULL, default true |
| created_at, updated_at | UTCDateTime | NOT NULL |

### `homes`: dropped by migration 0002 (2026-12-13, ADR 0005)
**Superseded.** Created by `0001_initial_auth`, removed by `0002_server_is_home`. Kept here for the history of 0001:
| Column | Type | Constraints |
| --- | --- | --- |
| id | Uuid | PK |
| name | String(100) | NOT NULL |
| created_at, updated_at | UTCDateTime | NOT NULL |

### `home_members` as created by 0001 (superseded 2026-12-13)
| Column | Type | Constraints |
| --- | --- | --- |
| home_id | Uuid | FK `homes.id` ON DELETE CASCADE, part of PK |
| user_id | Uuid | FK `users.id` ON DELETE CASCADE, part of PK, indexed |
| role | String(20) | NOT NULL, CHECK `role IN ('owner','member')` |
| created_at | UTCDateTime | NOT NULL |

### `home_members` after 0002 (2026-12-13, ADR 0005)
The household members of this server. One row per user who may use the home. No `home_id`.
| Column | Type | Constraints |
| --- | --- | --- |
| user_id | Uuid | PK (`pk_home_members`), FK `users.id` ON DELETE CASCADE (`fk_home_members_user_id_users`) |
| role | String(20) | NOT NULL, CHECK `role IN ('owner','member')` (`ck_home_members_role_valid`) |
| created_at | UTCDateTime | NOT NULL |

- Index `ux_home_members_single_owner`: UNIQUE on `(role)` WHERE `role = 'owner'`. A partial index, so at most one owner exists. Declared in the model with both `sqlite_where` and `postgresql_where` set to `text("role = 'owner'")`, so it is created the same way on PostgreSQL.
- The old `ix_home_members_user_id` is not recreated: `user_id` is now the primary key.
- Invariant kept by the service: every user created by `register` gets a row in the same transaction. A user without a row cannot log in or use a token (section 5). Deleting a row is how the owner will remove a member later.
- Model: `app/models/home.py` keeps `HomeMember` (renamed module is not worth the churn) and loses `Home`.

### `server_settings` (new 2026-12-13, ADR 0005)
Exactly one row: this server's identity and home name.
| Column | Type | Constraints |
| --- | --- | --- |
| id | Integer | PK (`pk_server_settings`), CHECK `id = 1` (`ck_server_settings_single_row`) |
| server_id | Uuid | NOT NULL, UNIQUE (`uq_server_settings_server_id`) |
| home_name | String(100) | NULL until the first owner registers |
| created_at, updated_at | UTCDateTime | NOT NULL |

- The row is created by migration 0002 (never by the app at runtime), so fresh and upgraded databases both have it. The start-up check (T11 `ensure_migrated`) is extended: if the row is missing the app refuses to start with "Server settings are missing. Run `alembic upgrade head` on a backed-up database."
- `server_id` is never changed by the app. A later "reset this server" tool could, which would make every phone treat it as a new server.
- A typed single-row table was chosen over a key-value table: real column types, NOT NULL where it matters, and Alembic tracks changes. New settings (for example the license key id later) become new nullable columns.
- Model: `app/models/server_settings.py` (`ServerSettings`).

### `sessions`
| Column | Type | Constraints |
| --- | --- | --- |
| id | Uuid | PK |
| user_id | Uuid | FK `users.id` ON DELETE CASCADE, indexed |
| token_hash | String(64) | NOT NULL, UNIQUE (`uq_sessions_token_hash`) |
| user_agent | String(255) | NULL (truncated). Kept for a future "signed-in devices" screen |
| created_at | UTCDateTime | NOT NULL |
| last_used_at | UTCDateTime | NOT NULL |
| expires_at | UTCDateTime | NOT NULL |
| revoked_at | UTCDateTime | NULL |

Client IP addresses are not stored, which keeps personal data to a minimum.

### Alembic migration plan
- `0001_initial_auth`, written by hand or autogenerated and then reviewed.
  - `upgrade()` creates `users`, then `homes`, then `home_members`, then `sessions`, along with their indexes and constraints. All constraint names follow the naming convention.
  - `downgrade()` drops the tables in reverse order.
- `alembic/env.py`:
  - Async engine with `render_as_batch=True` and `compare_type=True`.
  - The same pragmas listener as the app, so foreign keys are enforced during migrations.
  - Reads the URL from `Settings`, not from `alembic.ini`.
- Tests: upgrade to head and downgrade to base on a fresh SQLite file both succeed. After upgrade, `PRAGMA journal_mode` returns `wal` and `PRAGMA foreign_keys` returns `1`.
- Cleanup: expired or revoked sessions older than 30 days can be purged by a later worker task. Listed under Later; not needed now.
- **`0002_server_is_home`** (2026-12-13, ADR 0005, task T26). `down_revision = "0001_initial_auth"`. `0001` is not edited.
  - Portability: the table rebuild is done as "read rows into Python, drop, create, `op.bulk_insert`", not with `batch_alter_table` and not with rename tricks. Reasons: the primary key changes (SQLite needs a rebuild anyway), and on PostgreSQL a renamed table keeps its old constraint and index names (`pk_home_members`), which would clash with the new table. Household data is a handful of rows, so reading it into memory is fine. Reads use `sa.table(...)`/`sa.select(...)` with `sa.Uuid` and `UTCDateTime` columns, not raw SQL strings, so UUIDs and datetimes convert the same way on both databases.
  - `upgrade()`:
    1. Read every `home_members` row joined to `homes` (`user_id, role, created_at, home_id, home name`), and every `users.id, users.created_at`.
    2. Pick the owner: the `home_members` row with `role = 'owner'` and the earliest `created_at` (ties broken by `user_id`). If there is none, there is no owner.
    3. Create `server_settings` and insert one row: `id = 1`, `server_id` = the owner's old `home_id` (so the identity carries over) or a fresh `uuid4()` if there is no owner, `home_name` = the owner's home name or null, `created_at = updated_at = now (UTC)`.
    4. Drop `ix_home_members_user_id`, then `home_members`, then `homes`.
    5. Create the new `home_members` (section 7) and the partial index `ux_home_members_single_owner`.
    6. Insert one row per user: the chosen owner keeps `owner` and their membership `created_at`. Every other user becomes `member`, keeping the earliest `created_at` of their old memberships, or `users.created_at` if they had none.
    7. If more than one old owner existed, log a warning through the `alembic` logger: "N users who owned their own home are now members of <home name>." (Development databases only. The user's real database has one account, which becomes the owner.)
  - `downgrade()`:
    1. Read `server_settings` (id 1) and every `home_members` row.
    2. Drop `ux_home_members_single_owner`, `home_members` and `server_settings`.
    3. Recreate `homes` and the 0001 `home_members` exactly as in `0001` (same names, FK, CHECK and `ix_home_members_user_id`).
    4. If there is at least one member: insert one home with `id = server_id` and `name = home_name` (or "Home" if null), timestamps from `server_settings`; insert every member with that `home_id` and their role. If there are no members, insert nothing (an empty 0001 database has no homes).
    - The downgrade does not split users back into separate homes; that information is gone after the upgrade. It produces a valid 0001 state that 0001-era code can run with.
  - **Before upgrading the real database** (README, T28): stop the API, copy `data/smart_home.db` together with its `-wal` and `-shm` files (or run `sqlite3 data/smart_home.db ".backup data/smart_home.pre-0002.db"`), then run `alembic upgrade head`. Check: `alembic current` shows `0002_server_is_home`, and signing in with the existing account still works and shows the same home name.
  - Tests (T26): see section 11 backend item 12.
- Phone change (2026-12-13): **no new migration**. The existing nullable `phone String(20)` column holds the E.164 value. A DB CHECK constraint was considered and rejected. SQLite would need a batch table rebuild to add it, and every new country would need another migration. The API is the only writer.

---

## 8. Mobile app (`smart-home-mobile-app/`)

### Scaffold
- `create-expo-app` with the TypeScript template, `expo-dev-client`, Android package id `com.smarthome.app` (placeholder, see open question Q11). TypeScript `strict: true`.
- Libraries:
  - `@react-navigation/native` and `@react-navigation/native-stack` (with `react-native-screens` and `react-native-safe-area-context`)
  - `@tanstack/react-query`
  - `zustand`
  - `react-native-keychain`
  - `react-hook-form`, `zod` and `@hookform/resolvers`
- Dev tools: `jest-expo`, `@testing-library/react-native`, `eslint` (expo config), `prettier`. Maestro flows go in `e2e/`.
- **Superseded (2026-12-13, ADR 0006):** ~~Configuration: `EXPO_PUBLIC_API_BASE_URL` comes from `.env` and is not a secret. An `.env.example` is committed. In production builds, an `http://` base URL is refused at start-up. Cleartext HTTP is allowed only in development builds, for a LAN IP.~~
- Configuration (2026-12-13): **none at build time.** The server address is entered in the app (8.1) and saved on the device (8.2). `src/config.ts`, `__tests__/config.test.ts`, `.env.example`, the `EXPO_PUBLIC_API_BASE_URL` line in `jest.setup.js` and the comment in `app.config.ts` are removed (T32). Developers delete their local `.env` (it is git-ignored).

```
smart-home-mobile-app/
  app.config.ts            # android package, dev-client  (2026-12-13: no base URL; adds the T39 cleartext plugin)
  .env.example             # REMOVED 2026-12-13
  plugins/
    withAndroidCleartextForHomeNetworks.js   # (2026-12-13, T39) sets usesCleartextTraffic for release builds
  src/
    App.tsx                # QueryClientProvider + NavigationContainer + bootstrap
    config.ts              # REMOVED 2026-12-13 (was: apiBaseUrl, validated)
    server/                # (2026-12-13)
      address.ts           # parseServerAddress(), isHomeNetworkHost(), displayAddress()  (T29)
      serverStorage.ts     # saved servers + active id as one keychain JSON record      (T31)
      checkServer.ts       # GET /api/v1/server-info + validation + error messages      (T33)
    store/serverStore.ts   # (2026-12-13) zustand: servers, activeServerId              (T31)
    screens/ServerScreen.tsx  # (2026-12-13) address field, saved list, "Register my server" (T35)
    store/bootstrap.ts     # (2026-12-13) bootstrapApp(): servers first, then token     (T32)
    api/
      client.ts            # fetch wrapper: base URL, JSON, bearer, timeout 10 s, ApiError mapping
      auth.ts              # register(), login(), logout()
      me.ts                # getMe(), useMe() query hook
      types.ts             # TS types mirroring UserOut, HomeOut, AuthOut, MeOut, ErrorBody
    auth/
      tokenStorage.ts      # getToken / setToken / clearToken (react-native-keychain)
      validation.ts        # zod schemas for register/login forms
      phoneCountries.ts    # PHONE_COUNTRIES allow-list (India, Singapore), mirrors app/core/phone.py (T22)
    store/
      authStore.ts         # zustand
    navigation/
      RootNavigator.tsx    # Splash | AuthStack(Login, Register) | AppStack(Dashboard)
    screens/
      SplashScreen.tsx
      LoginScreen.tsx
      RegisterScreen.tsx
      DashboardScreen.tsx
    components/
      TextField.tsx  PrimaryButton.tsx  ComingSoonCard.tsx  ErrorBanner.tsx
      CountryCodeSelect.tsx  # JS-only dropdown (RN core Modal + Pressable), no native module (T23)
  __tests__/
  e2e/
```

### State
(2026-12-13: the server-related state and the changes to `authStore` are in 8.2 and 8.3. The list below is the stage-1 original; where it conflicts with 8.2 or 8.3, those win.)
- `authStore` (Zustand). It is not persisted itself; the token is persisted in keychain.
  - `status: 'booting' | 'signedOut' | 'signedIn'`
  - `token: string | null`
  - `bootstrap()`: reads the token from keychain and sets `signedIn` if one is found, otherwise `signedOut`.
  - `signIn(auth: AuthOut)`: saves the token to keychain, sets `token` and `status = 'signedIn'`, and seeds the `['me']` query with `{ user, homes: [home] }`.
  - `signOut()`: clears keychain, sets `token = null`, `status = 'signedOut'`, and runs `queryClient.clear()`.
- Server data goes through TanStack Query only. There is one query in stage 1: `['me']` → `GET /api/v1/me`, with `staleTime` of 5 minutes and `retry` of 2 for network errors and 0 for 4xx.
- The API client calls `authStore.signOut()` on any 401 from an authenticated request. Login and register 401s are handled by the form instead.

### Navigation
(2026-12-13: superseded by 8.4, which adds the server step. The original rules below still hold inside 8.4.)
- While `status === 'booting'`, the app shows `SplashScreen`, so a signed-in user never sees a flash of the login screen.
- `signedOut` shows the AuthStack: Login (initial) and Register.
- `signedIn` shows the AppStack: Dashboard.
- Switching stacks is driven by `status`, following the React Navigation auth-flow pattern. Screens never navigate to Dashboard by hand.

### Screens
**Login**
- Fields: Email, Password (masked, with a show/hide toggle). Buttons: "Sign in" and the link "Create an account".
- Client validation: email format, password not empty.
- On submit, the button shows a loading state and the form is disabled.
- Error handling:
  - 401 shows the inline banner "Email or password is incorrect".
  - 429 shows the server message.
  - A network error shows "Can't reach your home server. Check your connection."

**Register**
- Fields: Name, Email, Phone (optional: a country-code dropdown plus a number), Password, Confirm password.
- Client validation:
  - The zod rules mirror the server rules.
  - Confirm password must match, with the error "Passwords do not match".
- Error handling:
  - 409 `email_taken` puts "An account with this email already exists." under the Email field.
  - 422 `fields` are mapped onto their inputs. The server's `phone` key maps to the `phoneNumber` form field (see below).
  - 403 `registration_disabled` shows a banner.
- On 201, `signIn(auth)` runs and the navigator shows the Dashboard.

#### Phone field (changed 2026-12-13, ADR 0004)
**Allow-list constant.** `src/auth/phoneCountries.ts` holds one constant that mirrors the server table in 5.2:
```
PHONE_COUNTRIES = [
  { iso: 'IN', name: 'India',     dialCode: '+91', digits: 10 },
  { iso: 'SG', name: 'Singapore', dialCode: '+65', digits: 8 },
] as const              // ordered by name; a unit test asserts the order
type PhoneCountryIso = 'IN' | 'SG'
DEFAULT_PHONE_COUNTRY: PhoneCountryIso = 'IN'      // Q12
```

**Form values.** The single `phone` value is replaced by two:
- `phoneCountry: PhoneCountryIso`, default `'IN'`.
- `phoneNumber: string`, default `''`.

**zod rules** in `registerSchema`, in this order. Each error goes on `path: ['phoneNumber']`:
1. Trim. If the result is empty, the phone is valid and the country is ignored (Q13).
2. If it does not match `/^[0-9]+$/`, the error is "Use digits only, without the country code."
3. If its length is not the selected country's `digits`, the error is "Enter a 10-digit phone number for India." or "Enter an 8-digit phone number for Singapore." The text comes from the constant, so it always matches the server word for word.

**Request.** `toRegisterRequest` sends `phone: dialCode + trimmedDigits` when the number is not empty, and leaves `phone` out otherwise. `RegisterIn` in `src/api/types.ts` does not change.

**422 mapping.** `RegisterScreen` maps the server field `phone` to the form field `phoneNumber`. Every other field keeps its name. An unknown key still goes to the banner, as it does now.

**Layout.** Under the existing label "Phone (optional)" there is one row: `[ India (+91)  v ] [ number input ]`.
- `TextField` gets one new optional prop, `leading?: ReactNode`. It is rendered inside the bordered input row, before the `TextInput`. The `CountryCodeSelect` is passed in through it.
- The number input keeps the accessibility label "Phone (optional)", so the existing tests and E2E selectors still find it.
- The hint under the row changes with the country: "10 digits, without +91" for India and "8 digits, without +65" for Singapore. It replaces the old "+91..." hint.
- The number input uses `keyboardType="number-pad"`, `autoComplete="tel-national"` and `textContentType="telephoneNumber"`, plus `maxLength={15}`. That cap only guards against huge pastes. It is not set to the country length, because the input would then silently cut a pasted number instead of showing an error.
- Focus order is unchanged: Email "next" goes to the number input, and the dropdown is reached by tapping.

**Dropdown: `CountryCodeSelect`.** JS-only, built from React Native core components: `Pressable`, `Modal`, `View` and `Text`.
- Props: `value: PhoneCountryIso`, `onChange(iso)`, `disabled?: boolean`.
- Closed state: a `Pressable` that shows `"{name} ({dialCode})"` and a text caret.
  - `accessibilityRole="button"`.
  - `accessibilityLabel="Country code, {name} {dialCode}"`.
  - `accessibilityHint="Opens the list of country codes"`.
  - `accessibilityState={{ disabled, expanded: open }}`.
- Open state: a core `Modal` with `transparent`, `animationType="fade"`, and `onRequestClose` (the Android back button) closing it.
  - A full-screen backdrop `Pressable` also closes it.
  - The panel lists `PHONE_COUNTRIES` in their constant order, each row 48 dp or taller.
  - Each row has `accessibilityRole="radio"` and `accessibilityState={{ checked: iso === value }}`, and the selected row is marked visually.
  - Tapping a row calls `onChange` and closes the modal.
- It is disabled while the form is submitting, like the other inputs.
- When the country changes, the screen calls `trigger('phoneNumber')`, but only if the number field has already been touched or submitted. That way a length error updates straight away without nagging an untouched field.
- **No new dependency and no native code.** The change ships through Metro to the dev client already on the phone, and **no `npx expo run:android` rebuild is needed**. Native pickers such as `@react-native-picker/picker` were rejected: they would need a new dev-client build, and two options do not justify one.
- Scale-up: if the list grows past about 10 countries, add a search box to the same modal, still JS-only.

**Dashboard** (2026-12-13: additions in 8.5)
- Header: "Welcome, {user.name}" and the home name below it. A Logout button sits in the header. (2026-12-13: the home name now comes from `me.home.name`, not `me.homes[0].name`.)
- Three `ComingSoonCard`s, labelled "Cameras", "Door sensors" and "Recent alerts", each with the caption "Coming soon".
- While `me` is loading, it shows skeleton text.
- If `me` fails because of a network error, it shows an `ErrorBanner` ("Can't reach your home server") with a Retry button, and the cards still render.
- Logout asks "Log out?", then calls `POST /auth/logout` with a 5 s timeout and ignores any error. `signOut()` then always runs, and the Login screen appears.

### Accessibility and UX basics
- Every input has a label and `accessibilityLabel`.
- Errors are announced to screen readers.
- The keyboard "next" key moves between fields.
- Screens that hold a password use `secureTextEntry` and `autoComplete` hints (`email`, `password`, `new-password`, and `tel-national` for the phone number).
- The country dropdown is reachable with TalkBack: it is a button with an expanded state, and its options are radio rows with a checked state.

### 8.1 Server address and the "Register my server" check (new 2026-12-13, ADR 0006)

**What the user may type.** A host, `host:port`, or a full URL, optionally with a path (for a reverse proxy that serves the API under a prefix). Examples:

| Typed | Saved base URL | Why |
| --- | --- | --- |
| `192.168.1.20:8000` | `http://192.168.1.20:8000` | Private IP, so the default scheme is http |
| `http://192.168.1.20:8000/` | `http://192.168.1.20:8000` | Trailing slash removed |
| `localhost:8000` | `http://localhost:8000` | Loopback (used by the E2E flows with `adb reverse`) |
| `homeserver.tailnet-abc.ts.net` | `http://homeserver.tailnet-abc.ts.net` | Tailscale name; WireGuard encrypts it |
| `https://homeserver.tailnet-abc.ts.net` | same | https always allowed |
| `Home.Example.com` | `https://home.example.com` | Public name: default https, host lower-cased |
| `https://home.example.com:443/smarthome/` | `https://home.example.com/smarthome` | Default port and trailing slash removed, path kept |
| `http://home.example.com` | rejected | http to a public host (Q16) |
| `ftp://x`, `user:pw@192.168.1.20`, `192.168.1.20/?a=1`, `192.168.1.20:99999`, `my server` | rejected | Bad scheme, credentials, query, port, space |

**Parser** `src/server/address.ts` (T29). Pure TypeScript, no `URL` class (React Native's `URL` does not implement `hostname`/`port` getters), no new dependency.
- `parseServerAddress(input: string): { ok: true; baseUrl: string; homeNetwork: boolean } | { ok: false; error: string }`
- Steps, the first failure decides the message:
  1. Trim. Empty gives E1. Longer than 200 characters, or any whitespace inside, gives E2.
  2. Optional scheme `^[A-Za-z][A-Za-z0-9+.-]*://`. If present it must be `http` or `https` (any case), otherwise E3.
  3. Any `?` or `#` gives E2. Any `@` before the first `/` gives E4.
  4. Split authority and path at the first `/`. Authority is `host[:port]` or `[ipv6][:port]`. Port: digits only, 1 to 65535, otherwise E2.
  5. Host: an IPv4 literal (four parts 0 to 255), a bracketed IPv6 literal (hex digits and colons), or a DNS name (ASCII labels `[a-z0-9-]`, 1 to 63 characters, not starting or ending with `-`, total up to 253). Non-ASCII names give E2 (type the `xn--` form). Lower-case it.
  6. `isHomeNetworkHost(host)`: IPv4 in 10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, 100.64/10 (Tailscale); IPv6 `::1`, `fc00::/7`, `fe80::/10`; names `localhost`, single-label names (for example `homeserver`, which only a home router's DNS can answer), and names ending in `.local`, `.home.arpa` or `.ts.net`.
  7. No scheme typed: `http` if home network, else `https`.
  8. `http` and not home network gives E5.
  9. Drop the port if it is the scheme's default (80 or 443).
  10. Path: allowed characters `[A-Za-z0-9._~!$&'()*+,;=:@%/-]`, otherwise E2. Remove trailing slashes.
  11. `baseUrl = scheme + "://" + host + (port ? ":" + port : "") + path`.
- `displayAddress(baseUrl)`: the base URL without a leading `https://`. `http://` is kept, so the user can see when a connection is not encrypted.
- A DNS name that resolves to a private IP (for example `nas.mydomain.com`) is still treated as public and needs https. The app cannot know where a name resolves without a lookup; the user can type the IP instead. Documented in the README.

**Check** `src/server/checkServer.ts` (T33): `checkServer(input: string): Promise<{ serverId: string; baseUrl: string }>`, throwing `ServerCheckError(message)`.
1. `parseServerAddress(input)`; on failure throw with its message.
2. `GET {baseUrl}/api/v1/server-info` through the API client with an explicit `baseUrl` and `auth: false` (no token is ever attached to this call), timeout 10 s (`DEFAULT_TIMEOUT_MS`).
3. `NetworkError` (unreachable, DNS failure, timeout, TLS failure; fetch cannot tell these apart) gives E6.
4. Any `ApiError` (non-2xx, including an old Smart Home server without this endpoint) gives E7.
5. Validate the body with a zod schema: `product` must equal `"smart-home-server"`, `api_version` an integer, `server_id` a UUID. Extra fields are allowed (later license fields). A failure gives E7.
6. `api_version` not in `SUPPORTED_API_VERSIONS = [1]` gives E8.
7. Return `{ serverId: server_id (lower-cased), baseUrl }`.
- Redirects are followed by `fetch`. That is safe here because no token is sent; for authenticated calls Android's HTTP stack (OkHttp) drops the `Authorization` header when a redirect goes to another host.

**Messages** (exact text, kept in one constant module `src/server/messages.ts`; the screen shows each one under the address field):
| Id | Message |
| --- | --- |
| E1 | Enter your server address. |
| E2 | Enter an address like 192.168.1.20:8000 or https://home.example.com. |
| E3 | The address must start with http:// or https://, or with the host name. |
| E4 | Remove the user name and password from the address. |
| E5 | Use https:// for a server outside your home network. |
| E6 | Can't reach a server at this address. Check the address and port, and that the server is running. |
| E7 | This address is not a Smart Home server. |
| E8 | This server needs a different version of the app. Update the app and the server. |
| E9 | Couldn't save the server on this phone. Try again. |
| E10 | This address now belongs to a different server. Register it again below. |
| E11 | You can save up to 20 servers. |

### 8.2 Saved servers and the session token on the device (new 2026-12-13, ADR 0006)
**Where.** `react-native-keychain` (already installed), so there is **no new native module and no dev-client rebuild**. AsyncStorage is not installed and would need one. The server list is not secret, but it is tiny and read once at start-up, so the keychain's extra cost does not matter.

**Server record** `src/server/serverStorage.ts` (T31): keychain service `smart-home.servers`, username `servers`, password = JSON:
```
{ "v": 1,
  "activeServerId": "5b0c8f7e-..." | null,
  "servers": [ { "id": "5b0c8f7e-...",        // server_id from server-info
                 "baseUrl": "http://192.168.1.20:8000",
                 "homeName": "Priya's Home" | null,   // cached from /me, for the list only
                 "addedAt": "2026-12-13T10:00:00Z",
                 "lastUsedAt": "2026-12-13T10:00:00Z" } ] }
```
- `readServers()`: parse and validate with zod. Missing, unreadable or invalid gives `{ v: 1, activeServerId: null, servers: [] }` (first run) and a dev-only warning. An `activeServerId` that is not in the list becomes null.
- `writeServers(record)`: throws if the keychain refuses; callers show E9 and keep the old state.
- At most 20 servers (E11). ~~Removing saved servers is under Later.~~ (2026-12-16: removing is designed in the [update design](001-002-update-sign-ins-and-edit-details.md), 4.8.)

**Server store** `src/store/serverStore.ts` (zustand, T31):
- State: `status: 'booting' | 'ready'`, `servers: SavedServer[]`, `activeServerId: string | null`; selector `activeServer()`.
- `bootstrap()`: `readServers()`, then `status = 'ready'`.
- `saveAndActivate({ serverId, baseUrl })`: upsert by `serverId` (a known server gets its new `baseUrl`), set `lastUsedAt = now`, remove any *other* entry with the same `baseUrl` (that address now belongs to this server), set it active, write, and only then update the in-memory state.
- `setHomeName(serverId, name)`: update the cached name; the write is best effort.
- The store never touches tokens. Switching is orchestrated by the auth store (8.3), so the order of "revoke old token, then change server" lives in one place.

**Session token** `src/auth/tokenStorage.ts` (changed, T32): same keychain service `smart-home.session`, but the username is now the `server_id` the token was issued by.
- `getSession(): Promise<{ serverId: string; token: string } | null>`; `setSession(serverId, token)`; `clearSession()`.
- An entry from an older build (username `session`, not a UUID) is treated as no token and cleared. The developer's phone therefore shows the server page once after this change.
- Only one token is kept: the one for the active server (Q18). **Superseded (2026-12-16):** one keychain entry per saved server, `smart-home.session.<server_id>`, with migration of this entry ([update design](001-002-update-sign-ins-and-edit-details.md) 4.2, ADR 0012).

### 8.3 Auth store and API client (changed 2026-12-13)
**`authStore`** (T32):
- State adds `tokenServerId: string | null`.
- `bootstrap(activeServerId)`: read the session. If there is none, or its `serverId` differs from `activeServerId`, clear it and set `signedOut`. Otherwise `signedIn`.
- `signIn(auth, serverId)`: `serverId` is the active server id captured when the login or register request was **sent**. If the active server changed meanwhile, the token is dropped. Otherwise save the session, seed `['me']` with `{ user: auth.user, home: auth.home }` and set `signedIn`.
- `signOut()`: unchanged, plus `clearSession()`.
- **Superseded (2026-12-16):** `switchToServer` is replaced by `openServer` (no revoke of the old session, probe of the stored sign-in) and a new `removeServer`; see the [update design](001-002-update-sign-ins-and-edit-details.md) 4.5.
- New `switchToServer(target: { serverId; baseUrl })` (T34):
  1. If `target.serverId` is the active server: `saveAndActivate(target)` (updates the address if it changed) and return `'same'`. The session stays valid because the token is bound to the server id, which was just re-verified.
  2. Otherwise, if signed in: `POST /auth/logout` to the **current** server with the current token, 5 s timeout, errors ignored. Then `signOut()`.
  3. `serverStore.saveAndActivate(target)`. Return `'switched'`; the navigator shows Login for the new server.
  - The order (revoke and forget the old token, then change the active server) means the old token can never be sent to the new server.
  - If step 3 fails (E9), the user is signed out on the old server and sees its Login page with the error; nothing leaks.

**API client** `src/api/client.ts` (T32):
- `setAuthHooks` becomes `setClientHooks({ getActiveServer, getSession, onUnauthorized })`, still wired by the stores so the client imports no store.
- `request(path, { baseUrl?, auth = true, ... })`:
  - Base URL: `options.baseUrl`, else the active server's `baseUrl`. If there is neither, throw `NoServerError` (the navigator never shows a screen that calls the API without a server, so this is a programming error guard).
  - `options.baseUrl` together with `auth: true` is rejected (throws). An explicit address is only for the server check.
  - The bearer token is attached only when `auth` is true, a session exists, and `session.serverId === activeServer.id`. Otherwise the request goes without it.
  - `onUnauthorized()` runs only for a 401 on a request that actually carried the token.
- `useMe()` (T31): after a successful fetch it calls `serverStore.setHomeName(activeServerId, me.home.name)`. The query key stays `['me']`; the cache is cleared on every sign-out and switch.

### 8.4 Navigation and start-up (changed 2026-12-13, T36)
`RootNavigator` picks a phase from both stores. Screens still never navigate between stacks by hand.

| Phase | Condition | Stack and screens |
| --- | --- | --- |
| booting | `serverStore.status === 'booting'` or `authStore.status === 'booting'` | `SplashScreen` |
| noServer | `activeServerId === null` | ServerSetupStack: `ServerSetup` (`ServerScreen`, mode `firstRun`) |
| signedOut | server set, `authStore.status === 'signedOut'` | AuthStack: `Login` (initial), `Register`, `ChangeServer` (`ServerScreen`, mode `change`) |
| signedIn | server set, `signedIn` | AppStack: `Dashboard`, `SwitchServer` (`ServerScreen`, mode `switch`) |

- Start-up (`src/store/bootstrap.ts`, added in T32, `bootstrapApp()` called once from `App.tsx`): `await serverStore.bootstrap()`, then `await authStore.bootstrap(activeServerId)`. No network call happens before the first screen, so a signed-in user still lands on the Dashboard straight away, even offline (Q8).
- Transitions:
  - First open: ServerSetup, then "Register my server" succeeds, `saveAndActivate`, phase becomes signedOut, Login.
  - Login, "Change server": `navigate('ChangeServer')`. Choosing or registering a server activates it (no token exists, so nothing to revoke), then `goBack()` to Login, which now shows the new server.
  - Dashboard, "Switch server": `navigate('SwitchServer')`. Back returns to the Dashboard, still signed in. Choosing the current server returns to the Dashboard. Choosing another or registering a new one runs `switchToServer`, the phase becomes signedOut, and Login for the new server appears.
  - Logout or any 401: Login for the same server (unchanged).
- Param lists: `ServerSetupStackParamList { ServerSetup: undefined }`, `AuthStackParamList` adds `ChangeServer: undefined`, `AppStackParamList` adds `SwitchServer: undefined`.

### 8.5 Screens (new and changed 2026-12-13)
**ServerScreen** (`src/screens/ServerScreen.tsx`, T35), one component with `mode: 'firstRun' | 'change' | 'switch'`:
- Heading: firstRun "Connect your Smart Home server", with the intro "Enter the address of the Smart Home server in your home." Other modes: "Choose a server". Native header: hidden in firstRun, titled "Change server" / "Switch server" otherwise.
- **Saved servers** (modes change and switch, only when the list is not empty): heading "Saved servers", rows sorted by `lastUsedAt`, newest first. Each row shows `homeName ?? displayAddress` with `displayAddress` below; the active one also shows "Current".
  - Row: `Pressable`, `accessibilityRole="button"`, label "{name}, {address}" plus ", current server" for the active one, at least 48 dp high.
  - Tapping the current row: `goBack()`.
  - Tapping another row: runs `checkServer(row.baseUrl)` with a spinner on that row. If the answer's `server_id` differs from the row's id, show E10 and change nothing. On success continue as for a new server (below). E6/E7/E8 are shown under the list and nothing changes.
- **Add a server**: `TextField` label "Server address" (test id `input-server-address`), hint "For example 192.168.1.20:8000 or https://home.example.com", `keyboardType="url"`, `autoCapitalize="none"`, `autoCorrect={false}`, `autoComplete="off"`, `returnKeyType="go"` (submits). Button `PrimaryButton` "Register my server" (test id `button-register-my-server`).
  - While checking: the button shows loading, the field and rows are disabled.
  - Any error from 8.1 (E1 to E11) is shown as the field's error, so it is announced by TalkBack. The screen stays open and the address stays in the field.
  - Success: firstRun: `saveAndActivate`. change: `saveAndActivate`, then `goBack()`. switch: `switchToServer(target)`; `'same'` gives `goBack()`.
- Built from existing components (`FormScrollView`, `TextField`, `PrimaryButton`, `ErrorBanner`); no new dependency.

**Login** (changed, T36): under "Welcome back", a line "Server: {displayAddress}" and a link button "Change server" (test id `button-change-server`), disabled while signing in. A network error keeps the existing message "Can't reach your home server. Check your connection."

**Register**: unchanged. It posts to the active server.

**Dashboard** (changed, T37):
- Under the home name: "Server: {displayAddress(activeServer.baseUrl)}", `accessibilityLabel="Connected to server {address}"`. This is the "which server the user is connected to" line.
- Home name: `me.home.name`, falling back to the saved server's cached `homeName`; nothing is shown if both are null.
- A "Switch server" link button (test id `button-switch-server`) under the header, always shown (a user with one server uses it to add a second). It opens `SwitchServer`.
- Logout, the cards and the offline banner are unchanged.

### 8.6 Build, test and tooling impact (2026-12-13)
- No new npm dependency. T29 to T38 are JavaScript only and reach the installed dev client through Metro. Only T39 (release cleartext) changes native config and needs `npx expo run:android` or a release build.
- Debug builds already allow cleartext (the Expo debug manifest sets it), which is why `http://localhost:8000` works in the dev client today.
- Jest: `__tests__/config.test.ts` is deleted, the `EXPO_PUBLIC_API_BASE_URL` line leaves `jest.setup.js`, the keychain mock must keep separate entries per `service`, and `__tests__/testUtils.tsx` gains a helper that seeds an active server. Existing client, store, Login and Dashboard tests are updated for the new hooks and `me.home`.
- E2E: every flow first passes the server page when it shows (section 11 and T38).
- Scale-up path: per-server tokens for instant switching, or AsyncStorage for larger per-server data, both under Later.

---

## 9. Security notes
- **Passwords**: Argon2id via `pwdlib`. Plain passwords are never logged, and request bodies on `/auth/*` are never logged. The 128-character maximum stops very large inputs from being used to burn CPU.
- **Tokens**:
  - 256-bit random. Only the SHA-256 digest is stored.
  - Comparison happens through an indexed lookup of the hash, so there is no string compare to time.
  - Tokens are never put in URLs and never logged. Uvicorn access logs must not include the `Authorization` header (the default does not).
- **Logout** revokes server-side, so the acceptance criterion "old token no longer works" is met.
- **Generic login failure**: the same status, body and roughly the same timing for every failure reason (dummy hash).
- **Rate limiting**:
  - 20 auth requests per minute per IP, plus 5 failed logins per email per 15 minutes.
  - The limiter is in memory, so its counts reset on restart. That is acceptable for a single process.
  - Behind Cloudflare Tunnel every request appears to come from localhost, so set `TRUST_PROXY_HEADERS=true` there. Tailscale delivers real tailnet IPs.
- **Home isolation**: **Superseded (2026-12-13):** ~~all home-scoped routes go through `get_home_membership`, and a non-member gets 404.~~ Now (ADR 0005) each household is a separate server and database, so there is nothing to isolate inside one server. Every protected endpoint requires a valid session **and** a `home_members` row (section 5). Any registered account on a server is a member of that home (Q17).
- **Transport**:
  - HTTPS only in production, terminated by the tunnel. The API never listens on a public interface, and no router ports are opened.
  - CORS is disabled, because the client is a native app.
- **Mobile**:
  - The token lives only in Android Keystore-backed keychain, never in AsyncStorage.
  - No secrets are in the bundle; the base URL is not secret.
  - `queryClient.clear()` runs on logout so the next user does not see cached data.
- **Secrets**: none in this stage. All future secrets go in environment variables. `.env` is git-ignored and `.env.example` holds placeholders only.
- **Input**: Pydantic strict-ish validation, with `extra="forbid"` on input models. Names are stored as given and must be rendered as plain text, which React Native does by default.
- **Phone (2026-12-13)**:
  - The server is the authority. The app's checks are only for user experience, and the API rejects any phone outside the allow-list or of the wrong length, whatever the client sends.
  - The allow-list (+91 and +65 only) also limits where the later SMS alerts can send. This protects against SMS toll fraud to premium international numbers.
  - Digits are checked as ASCII `[0-9]`, so Unicode digits and look-alike characters cannot get through.
  - Phone numbers are personal data. They are never logged, error messages never echo them back, and the `/auth/*` request-body rule above already covers this.
  - The phone is still not verified. See Later.
- **Servers and tokens (2026-12-13, ADR 0005 and 0006)**:
  - **Token goes only to the server that issued it.** The token is stored with its `server_id`. The client attaches it only when that id equals the active server's id, and never on the explicit-address server check. Switching servers revokes the old session (best effort) and deletes the token *before* the new server becomes active. The query cache is cleared on every switch, so one home's data never shows under another.
  - **Address changes.** If a saved server's address is registered again and answers with the same `server_id`, the session stays; if a saved address answers with a different `server_id`, the app refuses to use it (E10). This stops a login form from sending the password to whatever machine now has the old IP address after a check. It is not a defence against an active attacker on a plain-http LAN, who can fake the answer; only https (or Tailscale) protects against that.
  - **Transport (Q16).** `http://` is allowed only to home-network and Tailscale hosts; everything else needs `https://`. On the home Wi-Fi the password and token travel unencrypted; this is accepted for a home LAN and documented. Release builds enable cleartext app-wide at the OS level (Android cannot limit it to IP ranges), so the JavaScript rule in the single API client is the real control; later stream URLs (MediaMTX) must use the same rule.
  - **No credentials in addresses.** Addresses with `user:password@` are rejected, so secrets never end up in the saved server list.
  - **Unauthenticated server-info** reveals only a product marker, the API major version and a random `server_id`. No home name, owner name, software version, user count or registration state. The `server_id` is not a secret and grants nothing.
  - **First registration becomes owner.** On a fresh server the first account to register is the owner. The README tells the owner to register on the home Wi-Fi before switching on the tunnel, and to set `REGISTRATION_ENABLED=false` once the family is registered (Q17).
  - **Error messages** on the server page never echo raw exception text, HTTP bodies or certificate details; they use the fixed messages E1 to E11.
  - Rate limits are unchanged. `server-info` is not limited (constant, in-memory answer).
  - The server list is in the keychain, not in logs. Addresses are not logged in production builds.
- **License check (later, decided in its own stage)**: the likely shape is that the backend checks with the vendor's server using its `server_id` and reports a license state through extra fields in `server-info` and `/me`, which the app's validation already allows. Nothing in stage 1 depends on a vendor service, so the app keeps working against a home server with no internet.

---

## 10. Failure cases
| Case | Behaviour |
| --- | --- |
| Duplicate email (including different case) | 409 `email_taken`. Nothing is created (the transaction is rolled back) |
| Two simultaneous registrations with the same email | The DB unique constraint means one returns 201 and the other 409 |
| Wrong password, unknown email or inactive user | 401 "Email or password is incorrect" |
| Repeated failed logins | 429 with `Retry-After`. The app shows the message |
| Registration disabled | 403 `registration_disabled` |
| Expired, revoked or garbage token | 401 `not_authenticated`. The app clears the token and shows Login |
| Logout while the server is unreachable | The app clears local state anyway. The server session stays valid until idle expiry (30 days). Documented limitation; a later "sign out all devices" screen covers it |
| App reopened while the server is unreachable | Dashboard with a "Can't reach your home server" banner and Retry (Q8) |
| Keychain read fails (for example, the device has been reset) | Treated as signed out, and the error is logged in dev |
| SQLite busy or locked | `busy_timeout` of 5 s. If it is exceeded, the server returns 503 `service_unavailable` "Server is busy, try again." and logs it |
| DB file or migrations missing | The app refuses to start with a clear log message ("run alembic upgrade head"). Tables are not auto-created |
| Request timeout on mobile (10 s) | Shown as a network error, and the form can be submitted again |
| Unhandled server exception | 500 `internal_error` "Something went wrong." with no stack trace in the body. The details are logged |
| Phone number left blank, with any country selected | Registers with `phone = null`. The country is ignored (Q13) |
| Phone number of the wrong length for the selected country | The client shows "Enter a 10-digit phone number for India." or "Enter an 8-digit phone number for Singapore." under the phone field and does not submit. If it is sent anyway, the server returns 422 with the same message under `fields.phone` |
| Phone number with spaces, dashes or other non-digits (for example, pasted) | The client shows "Use digits only, without the country code." The server returns the same 422 message |
| User changes the country after typing the number | The length error is re-checked straight away if the field was touched (for example, 8 digits is valid for Singapore and becomes an error after switching to India) |
| API called with another country code, no `+`, or an old app build sending `+1...` | 422 `fields.phone` "Choose India (+91) or Singapore (+65)." The current app maps it under the phone field |
| A dev database holds a phone saved under the old generic E.164 rule | Left as it is and returned as it is. It is not re-checked until a future edit-profile feature (ADR 0004) |
| Dropdown open when the Android back button is pressed | The modal closes and the selection does not change. The screen stays open |
| (2026-12-13) Server address empty, malformed, with credentials, bad port | Field error E1 to E4. Nothing is saved, no request is sent |
| `http://` address for a public host | Field error E5. Nothing is sent |
| Address unreachable, wrong port, DNS failure, timeout (10 s), bad TLS certificate | Field error E6. The screen stays open with the address kept |
| Address answers but is not a Smart Home server (404, HTML page, Metro, a router admin page, wrong `product`) | Field error E7 |
| Smart Home server with an unsupported `api_version` | Field error E8 |
| Keychain refuses to save the server list | Field error E9. The previous server list and active server stay as they were |
| A saved server's address now answers with a different `server_id` | E10 when the row is chosen. Nothing changes; the user can register the address as a new server |
| The same server registered under a second address (for example LAN IP and tailnet name) | One saved entry (matched by `server_id`) with the newest address. A signed-in session stays valid |
| 21st server | E11 |
| Saved server list unreadable or corrupt | Treated as first run (server page). The token is also discarded because its server is not active |
| Old install with a token saved before this change | The token has no `server_id`, so it is cleared; the app opens on the server page once |
| Switch server while the old server is unreachable | Logout to the old server times out after 5 s and is ignored; the token is deleted locally and the new server's Login opens. The old session stays valid on that server until idle expiry (same as logout offline) |
| Back pressed on the Switch server page | Returns to the Dashboard, still signed in, nothing revoked |
| App reopened with a saved server but the server is off | Signed in: Dashboard with the offline banner (Q8). Signed out: Login; signing in shows the network error |
| Login or register response arrives after the user changed the active server | The token is dropped (8.3); the user stays signed out on the new server |
| User's `home_members` row deleted while signed in | Next request returns 401; the app shows Login. Login with correct credentials returns the generic 401 |
| Two people register at the same moment on a fresh server | One becomes owner, the other member (partial unique index plus one retry) |
| Migration 0002 on a database with several owners (development only) | The earliest owner stays owner, the others become members, and a warning is logged |
| `server_settings` row missing at start-up | The API refuses to start with a clear message (section 7) |

---

## 11. Test plan headings
Backend (`smart-home-api/tests/`, pytest + httpx AsyncClient, temp SQLite file per test, migrated with Alembic):
1. Migrations: upgrade and downgrade on a fresh DB; WAL and foreign keys are on.
2. Security helpers: hash and verify, rehash, token generation length and entropy, hash stability.
3. Register: happy path (201 with user, home name and token that works on `/me`), field validation, the phone being optional or empty or invalid, password rules, duplicate email (including case), concurrent duplicate, `REGISTRATION_ENABLED=false`.
4. Login: happy path, wrong password, unknown email, inactive user (all with the identical body), email case-insensitivity, a new session for each login.
5. Logout: 204, then the same token gets 401 on `/me`; other sessions are unaffected; logout with a bad token gives 401.
6. Session lifetime: expiry, sliding touch throttle, absolute cap (use a frozen or injected clock).
7. `/me` and `/homes/{id}`: auth required; user B gets 404 on user A's home; an unknown UUID gives 404. (Superseded 2026-12-13 by item 13: `/homes/{id}` is removed.)
8. Rate limiting: per-IP and per-email 429 with `Retry-After`.
9. Error format: every error matches the `{error:{code,message,fields?}}` schema, and 422 is remapped.
10. `/health`.
11. Phone rules (2026-12-13), unit tests on `validate_phone` and API tests on register:
    - Valid: `+919876543210` and `+6581234567` are stored and returned unchanged.
    - Blank: `""` and `"   "` give null.
    - Wrong length: India with 9 or 11 digits, Singapore with 7 or 9 digits, and a dial code with no number (`+91`, `+65`). Each gives the country-specific message.
    - Non-digits: `+91 9876543210`, `+91-98765-43210`, `+9198765abcde`, and Unicode digits such as `+91` followed by ten Arabic-Indic digits. Each gives the digits-only message.
    - Not allowed: `+12025550123`, `+447911123456`, `919876543210` (no `+`), `+0...`. Each gives the country message.
    - The 422 body has the error under `fields.phone`.
    - The old generic-E.164 cases `+12345678` and `+123456789012345` are now invalid. Update the existing parametrised tests rather than delete them.
12. (2026-12-13) Migration 0002, in `tests/test_migrations.py`:
    - Fresh database at head: tables are exactly `alembic_version, home_members, server_settings, sessions, users`; `home_members` has PK `user_id`, one FK to `users` with CASCADE, the role CHECK, and the partial unique index; `server_settings` has one row with a UUID `server_id` and a null `home_name`.
    - A second `owner` row is rejected; any number of `member` rows is allowed; `server_settings` rejects `id = 2`.
    - Data upgrade: build a database at `0001`, insert owner A (home "Priya's Home", created first), owner B (own home, created later) and a session for each, then upgrade. `server_id` equals A's old home id, `home_name` is "Priya's Home", A is owner, B is member, both sessions still exist.
    - Downgrade back to `0001`: one home with `id = server_id` and A's name; A owner and B member in it; sessions intact. Upgrade again works.
    - Empty database: upgrade gives a fresh `server_id` and null name; downgrade leaves no homes.
    - No drift between the models and the migrations (`compare_metadata` is empty).
    - Superseded: the 0001-only assertions on `homes` and the `(home_id, user_id)` key move into the data-upgrade test, which runs at revision `0001`.
13. (2026-12-13) Household roles and access, API tests:
    - First registration returns `home.role = "owner"`, `home.name = "Priya's Home"` and `home.server_id` equal to server-info's; a second registration returns `member` and the same name and `server_id`.
    - Login and `/me` return the same `home`; `/me` has `home` and no `homes` key.
    - Deleting a user's `home_members` row: their token gets 401 on `/me`, and login with the right password gets the generic 401.
    - Concurrent first registrations (two tasks) end with exactly one owner.
    - `GET /api/v1/homes/<any uuid>` now returns 404 `not_found` with the uniform body, with or without a token.
14. (2026-12-13) `GET /api/v1/server-info`: 200 without a token, exact keys `product`, `api_version`, `server_id`; `server_id` matches the database and is stable across two app instances; `Cache-Control: no-store`; no home name or version in the body; start-up fails with the clear message when the `server_settings` row is missing.

Mobile (`smart-home-mobile-app/__tests__/`, Jest + React Native Testing Library, API mocked):
1. `tokenStorage` (keychain mocked).
2. `authStore`: bootstrap with and without a token, signIn, signOut (clears the query cache).
3. API client: bearer header, 401 leads to signOut, timeout leads to a network error, error body mapping.
4. LoginScreen: validation, generic error text, loading state, success switches the stack.
5. RegisterScreen: confirm-password mismatch, 409 shown on the email field, 422 field mapping, success.
6. DashboardScreen: welcome line and home name, three Coming soon cards, offline banner and retry, logout flow.
7. RootNavigator: splash, then the correct stack for each status.
8. Phone validation (2026-12-13), in `validation.test.ts`:
   - `PHONE_COUNTRIES` has exactly India then Singapore, sorted by name, with dial codes and lengths 10 and 8. The default is IN.
   - A blank number passes with either country.
   - Wrong length per country, and non-digits, give the exact messages from 5.2.
   - `toRegisterRequest` sends `+91`/`+65` followed by the digits, and leaves `phone` out when the number is blank.
9. `CountryCodeSelect`:
   - The closed state shows "India (+91)".
   - Pressing opens the modal with two options in order.
   - Choosing Singapore calls `onChange('SG')` and closes the modal.
   - The backdrop and `onRequestClose` close it without changing the value.
   - The disabled state does not open.
   - The accessibility role, label and checked state are correct.
10. RegisterScreen phone:
    - The dropdown defaults to India and the hint follows the country.
    - Wrong length and non-digits block the submit with the error under the phone field.
    - Switching the country re-checks the number.
    - A valid Singapore number sends `+65...`.
    - A blank number sends no `phone`.
    - A server 422 `fields.phone` appears under the phone field.
11. (2026-12-13) `address.test.ts`: every row of the 8.1 examples table; IPv4 range edges (172.15/172.16/172.31/172.32, 100.63/100.64/100.127/100.128, 192.169); bracketed IPv6 (`[::1]:8000`, `[fd00::1]`, a public `[2001:db8::1]` needing https); ports 0, 1, 65535, 65536; uppercase scheme and host; non-ASCII host; `displayAddress` keeps `http://` and drops `https://`.
12. (2026-12-13) `checkServer.test.ts` (fetch mocked): success returns `{serverId, baseUrl}` and sends no `Authorization` header; network error and timeout give E6; 404, 500, HTML body, wrong `product`, missing or non-UUID `server_id` give E7; `api_version: 2` gives E8; extra fields are accepted.
13. (2026-12-13) `serverStorage` and `serverStore`: first run is empty; corrupt JSON is treated as empty; upsert by `server_id` updates the address; an address taken over by another `server_id` replaces the old entry; a write failure leaves the state unchanged and throws; 20-server cap; `setHomeName`.
14. (2026-12-13) `tokenStorage` and `authStore`: the session is stored under the server id; an old `session` username is cleared; bootstrap with a token for another server signs out; `signIn` with a stale server id drops the token; `switchToServer` calls logout on the **old** base URL with the old token before activating the new server, then signs out and clears the cache; `'same'` keeps the session.
15. (2026-12-13) API client: base URL comes from the active server; `NoServerError` without one; the token is attached only when its server id matches; an explicit `baseUrl` never carries a token and rejects `auth: true`; a 401 on a request without a token does not sign out.
16. (2026-12-13) `ServerScreen`: firstRun shows the heading, field and button and no list; errors E1 to E8 appear under the field and the screen stays; loading disables inputs; success activates the server; change mode lists saved servers newest first, marks the current one, and `goBack()`s after a choice; a row whose server id changed shows E10; switch mode calls `switchToServer`.
17. (2026-12-13) `RootNavigator`: the four phases render Splash, the server page, Login and Dashboard; `bootstrapApp` reads servers before the token.
18. (2026-12-13) Login shows "Server: {address}" and "Change server" opens ChangeServer; Dashboard shows the server line, the home name from `me.home`, and "Switch server" opens SwitchServer.

E2E (`smart-home-mobile-app/e2e/`, Maestro on an Android emulator against a local API):
1. Register a new user, land on the dashboard.
2. Kill and relaunch the app, which opens directly on the dashboard.
3. Log out, land on Login, and check the old token is rejected (API-level check by the tester).
4. Log in with a wrong password and see the generic message.
5. Register a duplicate email and see the clear error.
6. (2026-12-13) Register with Singapore selected and an 8-digit number, and land on the dashboard. Separately, enter a 9-digit number with India selected and see the length error under the phone field.

(2026-12-13) Server setup changes all flows: the app now starts on the server page on a fresh install. A shared subflow `subflows/register-server.yaml` types `localhost:8000` and taps **Register my server** when the server page is showing, and does nothing otherwise. `launch-clean` and `open-app` also accept the server page as a "rendered" state. Flows 1 to 6 keep their checks.

7. **First-run register server** (`first-run-server.yaml`): clear app data (`clearState`, emulator only), open the app, see "Connect your Smart Home server" before anything else, enter `localhost:8000`, tap Register my server, land on Login showing "Server: http://localhost:8000". Stop and reopen the app: Login shows again with the same server, without the server page.
8. **Bad address** (`server-bad-address.yaml`): from a clean state, enter `localhost:9` (nothing listening) and see E6; enter `localhost:8081` (Metro, which is not a Smart Home server) and see E7; enter `http://example.com` and see E5. The server page stays each time. Then enter `localhost:8000` and land on Login.
9. **Switch server** (`switch-server.yaml`): needs a second test API on port 8002 (its own temporary database) and `adb reverse tcp:8002 tcp:8002`. Register on server A (`localhost:8000`), Dashboard shows "Server: http://localhost:8000". Tap Switch server, press Back, still on the Dashboard. Tap Switch server, register `localhost:8002`, land on Login showing `localhost:8002`; register a user there, Dashboard shows `localhost:8002`. Tap Switch server, choose server A from Saved servers, land on Login for `localhost:8000`, sign in with A's account and see A's welcome line.
- The old-token check stays a tester step: after switching away from A, A's previous token gets 401 from A's API.

---

## 12. Later (noticed, not built now)
- Password reset by email (needs the email provider from the alerts stage).
- Edit profile and rename home. Invite family members (`home_members.role = member`).
- (2026-12-13) **Owner approval of new members** (or invite codes) before the camera stage, because any new account on a server joins that home (Q17). Also a one-time setup code printed in the server log for the first (owner) registration, so a stranger cannot become owner of a freshly exposed server.
- (2026-12-13) Owner screens to remove a member (delete the `home_members` row) and to hand over ownership.
- (2026-12-13) Remove or rename a saved server in the app; one token per saved server for instant switching (Q18). **2026-12-16: remove and one token per server are now designed in the [update design](001-002-update-sign-ins-and-edit-details.md); renaming a saved server stays Later.**
- (2026-12-13) License check against the vendor's server, bound to `server_id` and surfaced through `server-info` and `/me` (section 9). Needs its own requirement and ADR, including what happens when the home has no internet.
- (2026-12-13) QR code or LAN discovery (mDNS) to fill in the server address instead of typing it.
- (2026-12-13) Certificate pinning or trust-on-first-use for self-signed https servers on the LAN.
- "Signed-in devices" list and "sign out all devices".
- Periodic purge of expired or revoked sessions (worker task).
- Phone number verification before SMS alerts are enabled.
- More phone countries, and leading-digit or mobile-only rules (Q14). Add an entry to both allow-lists, with no migration.
- Showing and editing the phone on a profile screen. Split the stored E.164 value back into country and digits using the allow-list prefixes (ADR 0004).
- Biometric unlock of the stored token (keychain access control).
- WebSocket auth using the same session token, and signed MediaMTX stream URLs.
- `docs/architecture.md` overview once Frigate/MQTT is designed.
- iOS build (bundle id, APNs via FCM).
- Scale-up: PostgreSQL plus a shared rate-limit store (Redis) if more than one API instance is ever needed.

Additional open question:
- **Q11**: Android application id and app display name. The placeholders are `com.smarthome.app` and "Smart Home". The user should choose the final values before the first release build, because the id cannot change afterwards.
- **Q14** (2026-12-13): Should phone numbers also be checked for valid leading digits? For example, Indian mobiles start with 6 to 9, and Singapore numbers start with 3, 6, 8 or 9 (or 8 and 9 only, if only mobiles should receive SMS). This design enforces only digits-only and the exact length, as asked.
- **Q12/Q13 confirmation**: India is selected by default, and a blank number ignores the country. Please confirm both.
- **Q16 to Q18** (2026-12-13): see the table in section 2 (http on home networks, who may register now that accounts join the home, re-login when switching back).

---

## 13. Task list (developer: one task at a time, in order)

Each task must end with the developer's standard checks passing for the project it touches. The backend checks are `ruff check . && mypy app && pytest -q`. The mobile checks are `npx tsc --noEmit && npx eslint . && npx jest`.

### Backend

**T1. Scaffold `smart-home-api/` project**
- Files: `smart-home-api/pyproject.toml`, `.gitignore`, `.env.example`, `README.md`, `app/__init__.py`, `app/main.py`, `app/core/config.py`, `app/api/health.py`, `tests/conftest.py`, `tests/test_health.py`.
- Done when:
  - `python -m venv .venv` then `pip install -e ".[dev]"` installs on Python 3.14.
  - `uvicorn app.main:app` serves `GET /health` → `{"status":"ok"}`.
  - `Settings` loads every variable in section 4 with its defaults.
  - ruff, mypy (strict) and pytest are green.

**T2. Uniform error handling**
- Files: `app/core/errors.py`, `app/schemas/common.py`, `app/main.py`, `tests/test_errors.py`.
- Done when:
  - `AppError(code, message, status, fields=None)` renders as `{error:{code,message,fields?}}`.
  - `RequestValidationError` is remapped to 422 `validation_error` with a per-field `fields` map.
  - Unhandled exceptions return 500 `internal_error` with no stack trace in the body.
  - 404 and 405 use the same format.
  - Tests cover each case.

**T3. Database layer**
- Files: `app/db/base.py` (naming convention, `UTCDateTime`), `app/db/session.py` (async engine, pragma listener, `get_db`), `tests/test_db.py`.
- Done when:
  - A connection reports `journal_mode=wal`, `foreign_keys=1` and `busy_timeout=5000`.
  - `UTCDateTime` round-trips an aware UTC datetime and rejects naive input.
  - The `data/` directory is created if missing.

**T4. Models and initial Alembic migration**
- Files: `app/models/{__init__,user,home,session}.py`, `alembic.ini`, `alembic/env.py`, `alembic/versions/0001_initial_auth.py`, `tests/test_migrations.py`.
- Done when:
  - The four tables exactly match section 7: names, types, unique constraints, CHECK, foreign keys with cascade, and indexes.
  - `alembic upgrade head` and `alembic downgrade base` both succeed on a fresh file.
  - `alembic check` reports no diff between the models and the migration.
  - `conftest.py` builds each test DB with Alembic, not `create_all`.

**T5. Security helpers**
- Files: `app/core/security.py`, `tests/test_security.py`.
- Done when:
  - It provides `hash_password`, `verify_password` (returns whether the password is valid plus an optional new hash), `DUMMY_HASH`, `new_session_token()` (from `secrets.token_urlsafe(32)`) and `hash_token()` (SHA-256 hex).
  - Unit tests cover these and their edge cases.

**T6. Auth schemas and auth service: register**
- Files: `app/schemas/{auth,user,home}.py`, `app/services/auth_service.py`, `tests/test_auth_service.py`.
- Done when:
  - `RegisterIn` validation implements section 5.2: normalisation, phone E.164 with empty string treated as null, password rules, `extra="forbid"`. (The phone rule is tightened to the country allow-list by T21.)
  - `register()` creates the user, home (named per Q1), owner membership and session in one transaction and returns the plain token.
  - A duplicate email raises `email_taken`, caught from `IntegrityError`.
  - Unit tests cover the duplicate case and the home-name rule.

**T7. Auth dependency and session lifetime**
- Files: `app/api/deps.py`, `app/services/auth_service.py` (resolve and touch), `app/core/clock.py` (injectable `now()`), `tests/test_sessions.py`.
- Done when:
  - `get_current_session` implements the 5 steps in section 5.
  - Throttled touching is tested, as are idle expiry, the absolute cap, revoked sessions and inactive users, all using the injectable clock.
  - Every failure returns the same 401 body with `WWW-Authenticate: Bearer`.

**T8. Endpoints: register, login, logout**
- Files: `app/api/v1/__init__.py`, `app/api/v1/auth.py`, `app/services/auth_service.py` (login with dummy hash, rehash; logout), `app/main.py`, `tests/api/test_auth_api.py`.
- Done when all of the following match section 5:
  - 201, 409, 403, 422 on register.
  - 200 and 401 on login, with the 401 body exactly "Email or password is incorrect" for unknown email, wrong password and inactive user.
  - 204 on logout, after which the token gets 401.
  - `REGISTRATION_ENABLED=false` returns 403.

**T9. Endpoints: `/me` and `/homes/{home_id}` with the membership dependency**
- Files: `app/api/deps.py` (`get_home_membership`), `app/api/v1/{me,homes}.py`, `tests/api/test_me_homes.py`.
- Done when:
  - `/me` returns the user and one home.
  - User B gets 404 on user A's home id, and an unknown id gets 404.
  - Both endpoints return 401 without a token.

**T10. Rate limiting**
- Files: `app/core/rate_limit.py`, `app/api/v1/auth.py`, `tests/api/test_rate_limit.py`.
- Done when:
  - The 21st auth request in a minute from one IP returns 429 with `Retry-After`.
  - The 6th failed login for one email within 15 minutes returns 429.
  - Limits come from settings.
  - `TRUST_PROXY_HEADERS` controls which IP is used, and is tested both ways.
  - The limiter can be reset between tests.

**T11. Backend README and run script**
- Files: `smart-home-api/README.md`, optional `scripts/start.sh`.
- Done when:
  - A fresh clone can be set up following the README: copy `.env.example` to `.env`, create and activate `.venv`, run `pip install -e ".[dev]"`, run `alembic upgrade head`, run uvicorn.
  - The README documents the tunnel/HTTPS expectation and `REGISTRATION_ENABLED`.
  - On start-up the app fails with a clear message if migrations have not been applied.

### Mobile

**T12. Scaffold `smart-home-mobile-app/`**
- Files: the Expo TypeScript project, `app.config.ts`, `.env.example`, `tsconfig.json` (strict), ESLint, Prettier and Jest (`jest-expo`) config, `src/App.tsx` placeholder, `src/config.ts`, `__tests__/config.test.ts`.
- Done when:
  - An Android dev build (`npx expo run:android`) launches and shows the placeholder screen.
  - tsc, eslint and jest are green.
  - `config.ts` rejects a missing base URL, and rejects an `http://` URL in production.

**T13. API client and types**
- Files: `src/api/{client,types,auth,me}.ts`, `__tests__/api/client.test.ts`.
- Done when:
  - The client sets JSON headers and the bearer header from the store, has a 10 s timeout, and maps errors to an `ApiError` with `{status, code, message, fields}` or a `NetworkError`.
  - A 401 on an authenticated call triggers the sign-out hook.
  - Typed functions `register`, `login`, `logout` and `getMe` exist.
  - Tests use a mocked `fetch`.

**T14. Token storage and auth store**
- Files: `src/auth/tokenStorage.ts`, `src/store/authStore.ts`, `__tests__/auth/*.test.ts`.
- Done when:
  - It uses `react-native-keychain` (mocked in tests).
  - `bootstrap`, `signIn` and `signOut` behave as in section 8.
  - `signOut` clears keychain and the query cache.
  - A failed keychain read is treated as signed out.

**T15. Navigation and splash**
- Files: `src/navigation/RootNavigator.tsx`, `src/screens/SplashScreen.tsx`, `src/App.tsx`, `__tests__/navigation/RootNavigator.test.tsx`.
- Done when:
  - Status `booting`, `signedOut` and `signedIn` render Splash, Login and Dashboard placeholders respectively.
  - No screen calls `navigate` to switch between the auth and app stacks.

**T16. Shared form components and validation schemas**
- Files: `src/components/{TextField,PrimaryButton,ErrorBanner,ComingSoonCard}.tsx`, `src/auth/validation.ts`, `__tests__/auth/validation.test.ts`.
- Done when:
  - The zod schemas mirror the server rules, including confirm-password matching and an optional E.164 phone. (The phone becomes a country plus a number in T22.)
  - The components have accessibility labels.

**T17. Login screen**
- Files: `src/screens/LoginScreen.tsx`, `__tests__/screens/LoginScreen.test.tsx`.
- Done when:
  - Validation, the loading state and the 401 generic message work as in section 8.
  - 429 and network errors are shown.
  - On success the store's `signIn` is called.
  - The "Create an account" link opens Register.

**T18. Register screen**
- Files: `src/screens/RegisterScreen.tsx`, `__tests__/screens/RegisterScreen.test.tsx`.
- Done when:
  - Confirm-password mismatch is blocked on the client.
  - A 409 is shown under Email, 422 fields are mapped, and 403 shows a banner.
  - Success signs the user in.

**T19. Dashboard screen and logout**
- Files: `src/screens/DashboardScreen.tsx`, `__tests__/screens/DashboardScreen.test.tsx`.
- Done when:
  - It shows "Welcome, {name}", the home name and three "Coming soon" cards.
  - It has a loading skeleton, plus an offline banner with Retry.
  - Logout confirms, calls the API (ignoring errors), clears state and shows Login.

**T20. Maestro E2E flows and Android run guide**
- Files: `smart-home-mobile-app/e2e/{register,relaunch,logout,login-wrong-password,register-duplicate}.yaml`, `smart-home-mobile-app/README.md`.
- Done when:
  - The five flows from section 11 pass on an Android emulator against a local API, with the base URL set to `http://10.0.2.2:8000` in dev.
  - The README explains how to set `EXPO_PUBLIC_API_BASE_URL`, build the dev client, and run the flows.

### Phone country-code change (requirement change 2026-12-13, ADR 0004)
Order: T21 can be done on its own. T22, then T23, then T24 build on the existing T16 and T18 code. T25 comes after T20. None of these tasks adds a native dependency, so the dev client already installed on the phone keeps working without `npx expo run:android`.

**T21. Backend: phone country allow-list validation**
- Files:
  - `smart-home-api/app/core/phone.py` (new): a `PHONE_COUNTRIES` table (India +91 with 10 digits, Singapore +65 with 8 digits, ordered by name) and `validate_phone(value: str) -> str`, which raises `ValueError` with the 5.2 messages.
  - `app/schemas/auth.py`: remove `_PHONE_RE`. The `_check_phone` validator calls `validate_phone`. The `_clean_phone` trim-and-empty-to-null behaviour stays.
  - `tests/test_phone.py` (new).
  - `tests/test_auth_service.py`: update `test_phone_valid` and `test_phone_invalid`.
  - `tests/api/test_auth_api.py`: add 422 phone cases.
- Done when:
  - Every case in section 11 backend item 11 passes, with the exact messages.
  - `+919876543210` and `+6581234567` register and are returned unchanged in `UserOut.phone`.
  - Blank and whitespace phones are still null.
  - The old cases `+12345678` and `+123456789012345` now return 422 "Choose India (+91) or Singapore (+65)."
  - Digits are checked with an ASCII-only regex, and an Arabic-Indic digit case is tested.
  - No model change and no new Alembic file. `alembic check` reports no diff.
  - ruff, mypy (strict) and pytest are green.

**T22. Mobile: phone countries constant and validation**
- Files:
  - `smart-home-mobile-app/src/auth/phoneCountries.ts` (new): `PHONE_COUNTRIES`, `PhoneCountryIso`, `DEFAULT_PHONE_COUNTRY = 'IN'`, and a helper that returns a country by ISO code.
  - `src/auth/validation.ts`: replace `phone` and `E164` with `phoneCountry` and `phoneNumber`, following the rules in section 8. `toRegisterRequest` builds `dialCode + digits`.
  - `__tests__/auth/validation.test.ts`: replace the phone cases.
- Done when:
  - The constant is India then Singapore, sorted by name, with lengths 10 and 8, and a test asserts the order.
  - A blank number passes with either country.
  - Non-digits give "Use digits only, without the country code."
  - Wrong length gives "Enter a 10-digit phone number for India." or "Enter an 8-digit phone number for Singapore.", on path `phoneNumber`.
  - `toRegisterRequest` returns `phone: '+6581234567'` for SG plus `81234567`, and leaves `phone` out when the number is blank.
  - `RegisterIn` in `src/api/types.ts` is unchanged.
  - tsc, eslint and jest are green. `RegisterScreen` may still fail to compile until T24; if so, do T22 to T24 on one branch and run the checks at the end of each task with only the RegisterScreen tests skipped, and remove the skip in T24.

**T23. Mobile: `CountryCodeSelect` component and `TextField` `leading` prop**
- Files:
  - `smart-home-mobile-app/src/components/CountryCodeSelect.tsx` (new).
  - `src/components/TextField.tsx`: add an optional `leading?: ReactNode`, rendered inside the input row before the `TextInput`.
  - `__tests__/components.test.tsx`: add cases.
- Done when:
  - It uses only React Native core components (`Modal`, `Pressable`, `View`, `Text`), and `package.json` has no new dependency.
  - It behaves as in section 8, and every item in section 11 mobile item 9 is tested.
  - The existing `TextField` tests still pass unchanged.
  - tsc, eslint and jest are green.

**T24. Mobile: Register screen uses the country code and number**
- Files:
  - `smart-home-mobile-app/src/screens/RegisterScreen.tsx`:
    - The default values are `phoneCountry: 'IN'` and `phoneNumber: ''`.
    - `CountryCodeSelect` is passed as `leading` to the phone `TextField`.
    - The hint follows the country.
    - The keyboard is `number-pad`, with `maxLength={15}` and `autoComplete="tel-national"`.
    - `trigger('phoneNumber')` runs on a country change once the field is touched or submitted.
    - The server's `phone` 422 field maps to `phoneNumber`.
  - `__tests__/screens/RegisterScreen.test.tsx`: update the phone tests.
- Done when:
  - Every item in section 11 mobile item 10 is tested and passes.
  - The phone input keeps the accessibility label "Phone (optional)".
  - The app hot-reloads onto the existing dev client and the dropdown works on the Android phone with no `npx expo run:android`. This is a manual check by the developer.
  - tsc, eslint and jest are green.

**T25. Maestro flow for the phone field** (after T20)
- Files: `smart-home-mobile-app/e2e/register-phone.yaml` (new), and the flow list in `smart-home-mobile-app/README.md`.
- Done when:
  - E2E flow 6 from section 11 passes on an Android emulator against a local API that includes T21: register with Singapore and 8 digits and land on the dashboard; with India selected, 9 digits shows the length error.
  - It uses fake numbers only (for example `+6581234567`), never real ones.

### Product-model change: server setup and one server per home (requirement change 2026-12-13, ADR 0005 and 0006)
Order: backend T26, T27, T28, then mobile T29 to T38 in order; T39 last and only after Q16 is confirmed. T26 and T27 go on one branch: after T26 only `tests/test_migrations.py` and `tests/test_db.py` must pass (the old service code still imports `Home`), and the full backend checks must be green at the end of T27. T30 needs the T27 API for its manual check. T29 to T38 add no native dependency; only T39 needs a native rebuild.

Earlier tasks affected (already built, not redone): T4 and T9 (homes, `/homes/{id}`), T12 (`config.ts`), T13 and T14 (client hooks, token storage), T19 (home name), T20 and T25 (flows and README). Their changes are inside the tasks below.

#### Backend

**T26. Migration 0002 and models: drop homes, membership without home, server settings**
- Files:
  - `smart-home-api/app/models/home.py`: remove `Home`; `HomeMember` keyed by `user_id` only, with the role CHECK and the partial unique index `ux_home_members_single_owner` (`sqlite_where` and `postgresql_where`).
  - `app/models/server_settings.py` (new): `ServerSettings` as in section 7.
  - `app/models/__init__.py`.
  - `alembic/versions/0002_server_is_home.py` (new), following the migration plan in section 7. `0001_initial_auth.py` is not edited.
  - `tests/test_migrations.py`: replace the 0001 table assertions with section 11 backend item 12.
- Done when:
  - Every case in section 11 backend item 12 passes, including the data upgrade from a seeded `0001` database (two owners), the downgrade back to `0001`, and upgrade again.
  - `compare_metadata` reports no drift; `alembic upgrade head` and `alembic downgrade base` work on a fresh file.
  - The SQL in the migration uses SQLAlchemy constructs only (no SQLite-only statements).
  - Manual check on a **copy** of the real database (never the original): upgrade gives one owner with the existing home name and `server_id` equal to the old home id; downgrade and upgrade again work. The developer reports the result.
  - ruff and mypy pass on the new and changed files; see the branch note above for pytest.

**T27. Auth service, auth dependency and responses on the one-home model**
- Files:
  - `app/services/server_service.py` (new): `get_server_settings(db)`, `claim_home_name(db, name, now)` (sets it only when null).
  - `app/services/auth_service.py`: `register` creates user, `HomeMember` (owner if no owner exists, else member; savepoint and one retry as member on the owner index) and session; sets the home name for a new owner; `login` reads the role and returns the generic 401 when there is no membership row; `AuthResult` carries `ServerSettings` and the role; remove `default_home_name`'s use of `Home` (keep the function).
  - `app/schemas/home.py` (`HomeOut { server_id, name: str | None, role }`), `app/schemas/user.py` (`MeOut { user, home }`).
  - `app/api/deps.py`: `resolve_session` joins `home_members`; `AuthContext` gains `role`; delete `HomeAccess`, `get_home_membership`, `HomeAccessDep`.
  - `app/api/v1/me.py`; delete `app/api/v1/homes.py`; `app/api/v1/__init__.py`.
  - Tests: `tests/test_auth_service.py`, `tests/test_sessions.py` (membership-less user), `tests/api/test_auth_api.py`, `tests/api/test_me_homes.py` renamed to `tests/api/test_me.py`.
- Done when:
  - Section 5.2, 5.3, 5.5, 5.6 and the auth dependency steps are implemented.
  - Every case in section 11 backend item 13 passes, including concurrent first registrations giving exactly one owner.
  - `grep -r "Home\b\|home_id\|get_home_membership" app/` finds nothing except `HomeMember`, `HomeOut` and comments.
  - ruff, mypy (strict) and the whole pytest suite are green.

**T28. `GET /api/v1/server-info`, start-up settings check and backend README**
- Files:
  - `app/schemas/server.py` (new): `ServerInfoOut`.
  - `app/services/server_service.py`: `load_server_settings(engine)` raising a clear error if the row is missing.
  - `app/main.py`: the lifespan loads the settings after `ensure_migrated` and stores `server_id` on `app.state`; a missing row stops start-up with the section 7 message.
  - `app/api/v1/server_info.py` (new), `app/api/v1/__init__.py`.
  - `tests/api/test_server_info.py` (new), `tests/test_startup.py`.
  - `smart-home-api/README.md`: endpoint table (add server-info, remove homes, `/me` returns `home`); "Upgrading to 0002" (back up the database file with its `-wal`/`-shm`, then `alembic upgrade head`, then check); "Connecting the app" (what address to type: LAN IP and port, tailnet name, or https URL; http only on the home network); owner first, then `REGISTRATION_ENABLED=false` (Q17).
- Done when:
  - Section 5.1a is implemented and every case in section 11 backend item 14 passes.
  - `/health` is unchanged and its test still passes.
  - ruff, mypy (strict) and pytest are green.

#### Mobile

**T29. Server address parser and messages**
- Files: `smart-home-mobile-app/src/server/messages.ts` (new, E1 to E11 from 8.1), `src/server/address.ts` (new: `parseServerAddress`, `isHomeNetworkHost`, `displayAddress`), `__tests__/server/address.test.ts` (new).
- Done when:
  - Every case in section 11 mobile item 11 passes, including every row of the 8.1 examples table.
  - The module does not use the `URL` class (checked by a grep in the developer's report) and `package.json` is unchanged.
  - tsc, eslint and jest are green.

**T30. Mobile: adopt the new API shapes (`home` instead of `homes`)**
- Files: `src/api/types.ts` (`HomeOut { server_id, name: string | null, role }`, `MeOut { user, home }`, `ServerInfoOut`), `src/store/authStore.ts` (seed `['me']` with `{ user, home }`), `src/screens/DashboardScreen.tsx` (`data?.home.name`), `__tests__/testUtils.tsx` fixtures, `__tests__/auth/authStore.test.ts`, `__tests__/screens/DashboardScreen.test.tsx`.
- Done when:
  - No `homes` remains in `src/` or `__tests__/`.
  - tsc, eslint and jest are green.
  - Manual: with the existing `.env` still pointing at a T27 API, the dev client shows the home name on the Dashboard.

**T31. Saved servers: keychain storage and server store**
- Files: `src/server/serverStorage.ts` (new), `src/store/serverStore.ts` (new), `src/api/me.ts` (call `setHomeName` after a successful fetch), `jest.setup.js` (keychain mock keeps one entry per `service`, if it does not already), `__tests__/server/serverStorage.test.ts`, `__tests__/store/serverStore.test.ts` (new).
- Done when:
  - Section 8.2 (record format, validation, upsert by `server_id`, same-address replacement, 20-server cap, write-then-set) is implemented.
  - Every case in section 11 mobile item 13 passes.
  - No new dependency; tsc, eslint and jest are green.

**T32. Token bound to its server; API client uses the active server; remove the build-time URL**
- Files:
  - `src/auth/tokenStorage.ts`: `getSession`, `setSession(serverId, token)`, `clearSession`; old `session` username cleared.
  - `src/store/authStore.ts`: `tokenServerId`, `bootstrap(activeServerId)`, `signIn(auth, serverId)`.
  - `src/store/bootstrap.ts` (new): `bootstrapApp()`; `src/App.tsx` calls it instead of `authStore.bootstrap()`.
  - `src/api/errors.ts` (`NoServerError`), `src/api/client.ts` (`setClientHooks`, explicit `baseUrl`, token-attach rule, 401 rule from 8.3).
  - `src/screens/LoginScreen.tsx`, `src/screens/RegisterScreen.tsx`: capture the active server id when submitting and pass it to `signIn`.
  - Delete `src/config.ts`, `__tests__/config.test.ts`, `.env.example`; remove the `EXPO_PUBLIC_API_BASE_URL` line from `jest.setup.js` and the comment from `app.config.ts`.
  - Tests: `__tests__/auth/tokenStorage.test.ts`, `__tests__/auth/authStore.test.ts`, `__tests__/api/client.test.ts`, Login and Register screen tests.
- Done when:
  - Section 11 mobile item 15 and the non-switch parts of item 14 pass.
  - `grep -r EXPO_PUBLIC_API_BASE_URL smart-home-mobile-app --exclude-dir=node_modules` finds nothing.
  - tsc, eslint and jest are green. (The app cannot be used on a device again until T36 adds the server page; that is expected.)

**T33. "Register my server" check**
- Files: `src/server/checkServer.ts` (new: `checkServer`, `ServerCheckError`, `SUPPORTED_API_VERSIONS = [1]`, zod schema), `src/api/server.ts` (new: `getServerInfo(baseUrl)` via `request` with explicit `baseUrl` and `auth: false`), `__tests__/server/checkServer.test.ts` (new).
- Done when:
  - Section 8.1 "Check" steps 1 to 7 are implemented with the exact messages.
  - Every case in section 11 mobile item 12 passes, including "no `Authorization` header is sent".
  - tsc, eslint and jest are green.

**T34. Switch server in the auth store**
- Files: `src/store/authStore.ts` (`switchToServer`), `__tests__/auth/authStore.test.ts`.
- Done when:
  - The three steps in 8.3 run in that order: the logout call goes to the old base URL with the old token (5 s, errors ignored), then local sign-out and cache clear, then `saveAndActivate`.
  - Choosing the active server returns `'same'`, keeps the session and updates the address.
  - A failed save leaves the user signed out on the old server and rethrows (E9).
  - The switch parts of section 11 mobile item 14 pass; tsc, eslint and jest are green.

**T35. Server screen**
- Files: `src/screens/ServerScreen.tsx` (new), `__tests__/screens/ServerScreen.test.tsx` (new).
- Done when:
  - Section 8.5 ServerScreen is implemented for all three modes, using only existing components, with test ids `input-server-address` and `button-register-my-server`.
  - Every case in section 11 mobile item 16 passes, with the navigation object and stores mocked.
  - tsc, eslint and jest are green.

**T36. Navigation phases, start-up and the Login server line**
- Files: `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx` (phases from 8.4), `src/screens/LoginScreen.tsx` ("Server: {address}" and "Change server", test id `button-change-server`), `__tests__/navigation/RootNavigator.test.tsx`, `__tests__/screens/LoginScreen.test.tsx`.
- Done when:
  - Section 11 mobile item 17 and the Login part of item 18 pass.
  - No screen navigates between stacks by hand.
  - Manual on the dev client against a local API: a fresh install opens on the server page; `localhost:8000` (with `adb reverse`) opens Login; reopening the app goes straight to Login; "Change server" works.
  - tsc, eslint and jest are green.

**T37. Dashboard: server line and Switch server**
- Files: `src/screens/DashboardScreen.tsx`, `__tests__/screens/DashboardScreen.test.tsx`.
- Done when:
  - Section 8.5 Dashboard is implemented and the Dashboard part of section 11 mobile item 18 passes.
  - Manual: with two local APIs (ports 8000 and 8002), switching from the Dashboard ends on Login for the other server, and Back from the Switch server page keeps the user signed in.
  - tsc, eslint and jest are green.

**T38. Maestro flows for server setup, and the mobile README**
- Files: `e2e/subflows/register-server.yaml` (new), `e2e/subflows/open-app.yaml` and `e2e/subflows/launch-clean.yaml` (accept and pass the server page), `e2e/first-run-server.yaml`, `e2e/server-bad-address.yaml`, `e2e/switch-server.yaml` (new), `e2e/config.yaml` (order: first-run-server, server-bad-address, register, relaunch, logout, login-wrong-password, register-duplicate, register-phone, switch-server), `smart-home-mobile-app/README.md` (remove the `.env` and `EXPO_PUBLIC_API_BASE_URL` sections; explain the server page, the second test API on port 8002 and `adb reverse tcp:8002 tcp:8002`; note that `clearState` flows run on the emulator only).
- Done when:
  - All nine flows in section 11 E2E pass on an Android emulator against two local test APIs, and flows 1 to 6 still pass.
  - Only fake data is used.

**T39. Release builds: allow http to home-network servers** (only after Q16 is confirmed; needs a native rebuild)
- Files: `plugins/withAndroidCleartextForHomeNetworks.js` (new local config plugin, no npm dependency; sets `android:usesCleartextTraffic="true"` on `<application>` in the main manifest), `app.config.ts` (register it), `__tests__/withAndroidCleartextForHomeNetworks.test.ts` (new, like the CMake plugin test), `smart-home-mobile-app/README.md` (why it exists; the JavaScript rule in 8.1 is what limits http).
- Done when:
  - The plugin test passes, and `npx expo prebuild --platform android --no-install` (in a scratch copy or with the generated folder discarded) shows the attribute in `android/app/src/main/AndroidManifest.xml`.
  - A release build (`npx expo run:android --variant release`) reaches a server at a `192.168.x.x` address over http and an https server, and still refuses `http://example.com` with E5.
  - tsc, eslint and jest are green.
