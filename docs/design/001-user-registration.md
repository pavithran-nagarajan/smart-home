# Design 001: Registration, login and dashboard (stage 1)

Requirement: [docs/requirements/001-user-registration.md](../requirements/001-user-registration.md)
Also reads: [000 Product goals](../requirements/000-product-goals.md), [requirements README (standing decisions)](../requirements/README.md)
ADRs: [0001 Opaque session tokens](../adr/0001-opaque-server-side-session-tokens.md), [0002 SQLite WAL + async SQLAlchemy](../adr/0002-sqlite-wal-async-sqlalchemy.md), [0003 Home membership and registration policy](../adr/0003-home-membership-and-registration-policy.md), [0004 Phone as E.164 with a country allow-list](../adr/0004-phone-stored-as-e164-with-country-allowlist.md)
Status: Draft for review. Date: 2026-12-12. Updated 2026-12-13 for the phone change in the requirement (country-code dropdown plus a digits-only number). See Q4, Q12 to Q15, sections 5.2, 8, 9, 10 and 11, and tasks T21 to T25.

---

## 1. Goal
A user can create an account, sign in, and land on a dashboard. The dashboard shows a welcome line, their home's name, and three "Coming soon" cards. The user stays signed in across app restarts and can log out, and logging out revokes the token on the server.

This stage also scaffolds both projects, `smart-home-api/` and `smart-home-mobile-app/`, so that later stages (Frigate, alerts, streaming) only add modules.

### Out of scope (from the requirement)
Cameras, Frigate, live video, sensors, alerts, push/email/SMS, password reset by email, multiple homes, iOS build. No WebSocket or MQTT in this stage.

---

## 2. Assumptions and open questions
These decisions were made where the requirement is silent. Each one should be confirmed by the user.

| # | Question | Decision taken in this design |
| --- | --- | --- |
| Q1 | Where does "the home's name" come from? The form has no home field. | Registration auto-creates one home named `"<first word of name>'s Home"`. Renaming a home is a later feature. (ADR 0003) |
| Q2 | Should anyone who can reach the API be able to register? | **Confirmed by user 2026-12-13.** Yes by default. `REGISTRATION_ENABLED=false` turns registration off once the household is set up. Registration does not close automatically after the first user. (ADR 0003) |
| Q3 | Password rules? | Length 8 to 128 characters, no composition rules (NIST 800-63B style). Must not be the same as the email. Confirm password is checked on the client only. |
| Q4 | Phone format? | **Changed by the requirement 2026-12-13.** The phone is optional and entered as two fields: a country-code dropdown with exactly two options, **India (+91)** then **Singapore (+65)**, and a digits-only number. The number must be 10 digits for India and 8 for Singapore. The app joins the two into one E.164 string (`+919876543210`, `+6581234567`) and sends it as the existing `phone` field. The server accepts only those two dial codes, each with its exact length (ADR 0004). The phone is not verified in this stage; it is only stored for later SMS alerts. |
| Q5 | How long does "stay signed in" last? | 30 days of inactivity, sliding, with a 180-day absolute cap, after which the user must log in again. (ADR 0001) |
| Q6 | The "email already in use" error tells someone that an account exists for that email. | Accepted, because the acceptance criteria ask for it. It is mitigated by rate limiting and the registration flag. |
| Q7 | Secure token storage library? | `react-native-keychain`, following the standing developer rules. It is wrapped in `src/auth/tokenStorage.ts` so it can be swapped for `expo-secure-store` if keychain causes build trouble. |
| Q8 | What does the dashboard do when the home server is unreachable but a token exists? | It still opens the dashboard (acceptance: "goes straight to the dashboard") and shows a "Can't reach your home server" banner with a Retry button. Only a 401 sends the user back to Login. |
| Q9 | Python tooling? | **Confirmed by user 2026-12-13.** Python 3.14 (the version installed on the home machine). Standard-library `venv` + `pip` with `pyproject.toml` (dev tools in a `dev` optional-dependency group); uv is not installed. Lint with `ruff`, type-check with `mypy --strict` on `app/`. |
| Q10 | Expo SDK version? | Latest stable Expo SDK at scaffold time, TypeScript template, with `expo-dev-client` (dev builds, not Expo Go). The version is pinned in `package.json` once chosen. |
| Q12 | Which country is selected when the Register screen opens? | **Confirmed by user 2026-12-13.** **India (+91)**. It is first in the list and matches the previous "+91..." hint. The dropdown always has a value and never shows "none". |
| Q13 | What happens to the country when the number is left blank? | **Confirmed by user 2026-12-13.** The country is ignored. A blank number (empty or only spaces) means no phone: the app leaves `phone` out of the request and the server stores null. Nothing is checked about the country in that case. |
| Q14 | Digit rules beyond length (for example, Indian mobiles start with 6 to 9, Singapore numbers with 3, 6, 8 or 9)? | **Confirmed by user 2026-12-13: not added.** Only what the user asked for is enforced: ASCII digits 0 to 9 only, and the exact length for the country. A leading 0 counts as a digit, so `09876543210` (11 digits) fails the India length check. Leading-digit rules can be added later; it would be a one-line change on each side. |
| Q15 | Spaces, dashes or a pasted "+91" inside the number field? | Leading and trailing spaces are trimmed. Anything else that is not a digit (inner spaces, `-`, `+`, brackets) shows the error "Use digits only, without the country code." The app does not silently remove characters, so the user sees exactly the number that is saved. The input uses the `number-pad` keyboard, so in practice only pasting can produce non-digits. |

---

## 3. Architecture for this stage

```
Android app (Expo dev build)
   |  HTTPS, Authorization: Bearer <opaque token>
   v
Tunnel (Tailscale / Cloudflare)  -- no open router ports
   v
Uvicorn -> FastAPI (smart-home-api)
   |-- /health
   |-- /api/v1/auth/*   (register, login, logout)
   |-- /api/v1/me
   |-- /api/v1/homes/{home_id}
   v
SQLAlchemy 2 async + aiosqlite -> data/smart_home.db (WAL)
```
There is one API process and no worker in this stage. The rate limiter is in memory, which is fine for a single process.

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
    schemas/
      auth.py  user.py  home.py  common.py
    services/
      auth_service.py      # register, login, logout, resolve session
    api/
      deps.py              # get_current_session, get_current_user, get_home_membership
      health.py
      v1/
        __init__.py        # api_router with prefix /api/v1
        auth.py  me.py  homes.py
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
- Authentication uses `Authorization: Bearer <token>`. Every endpoint except `/health`, `/api/v1/auth/register` and `/api/v1/auth/login` requires a valid session.
- Home-scoped endpoints take `home_id` in the path and use the `get_home_membership` dependency. A home the caller is not a member of returns 404 `not_found`.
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
HomeOut   { id: uuid, name: str, role: "owner" | "member" }
AuthOut   { access_token: str, token_type: "bearer", expires_at: datetime, user: UserOut, home: HomeOut }
```

### 5.1 `GET /health`
- No auth. Returns 200 `{ "status": "ok" }`. It does not touch secrets and does not expose the version or DB path.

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
- `201` `AuthOut`. In one transaction the server creates the user, the home (named per Q1), the owner membership and a session. The user is signed in straight away.
- `409` `email_taken`, message "An account with this email already exists." The uniqueness check relies on the DB unique constraint, and an `IntegrityError` is caught. Do not depend on a pre-check alone, because two registrations can race.
- `403` `registration_disabled`, message "Registration is turned off on this home server."
- `422` `validation_error` with `fields`.
- `429` `rate_limited`, message "Too many attempts. Try again in a minute.", with a `Retry-After` header.

### 5.3 `POST /api/v1/auth/login`
Request `LoginIn`: `{ email: EmailStr, password: str (1 to 128) }`
- `200` `AuthOut`. A new session is created for each login. Existing sessions on other devices stay valid.
- `401` `invalid_credentials`, message exactly **"Email or password is incorrect"**. The same response is returned for unknown email, wrong password and inactive user. When the email is unknown, the server still runs one Argon2 verify against a fixed dummy hash so response times match.
- `422`, `429` as above. After `LOGIN_FAILS_PER_EMAIL` failures for one email within 15 minutes, the server returns 429 even if the password is correct. There is no permanent lockout.
- If the stored hash needs a rehash (`pwdlib` `verify_and_update`), the new hash is saved on successful login.

### 5.4 `POST /api/v1/auth/logout`
- Auth required. Sets `revoked_at = now` on the session that owns the presented token.
- Returns `204`. Calling it with an already revoked or unknown token returns `401`. The app ignores that 401 and clears local state anyway.

### 5.5 `GET /api/v1/me`
- Auth required. Returns `200` `MeOut { user: UserOut, homes: HomeOut[] }`. In stage 1, `homes` always has exactly one item.
- The dashboard uses this single call: the welcome line comes from `user.name` and the home name from `homes[0].name`.

### 5.6 `GET /api/v1/homes/{home_id}`
- Auth required and membership required. Returns `200` `HomeOut`, or `404` `not_found` if the home does not exist or the caller is not a member.
- This is the reference implementation of the home-ownership pattern that later camera and sensor endpoints will copy. The app does not use it in stage 1. It exists so the isolation test runs from day one.

### Authentication dependency (`app/api/deps.py`)
`get_current_session`:
1. Parse the bearer token. If it is missing or malformed, return 401 `not_authenticated`.
2. Compute the SHA-256 of the token and select the session joined to its user by `token_hash`.
3. Reject the request with 401 `not_authenticated` if the session is missing, `revoked_at` is set, `expires_at <= now`, or `user.is_active` is false.
4. If `now - last_used_at >= SESSION_TOUCH_INTERVAL_MINUTES`, set `last_used_at = now` and `expires_at = min(now + SESSION_IDLE_DAYS, created_at + SESSION_MAX_DAYS)`.
5. Return the session and its user.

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

### `homes`
| Column | Type | Constraints |
| --- | --- | --- |
| id | Uuid | PK |
| name | String(100) | NOT NULL |
| created_at, updated_at | UTCDateTime | NOT NULL |

### `home_members`
| Column | Type | Constraints |
| --- | --- | --- |
| home_id | Uuid | FK `homes.id` ON DELETE CASCADE, part of PK |
| user_id | Uuid | FK `users.id` ON DELETE CASCADE, part of PK, indexed |
| role | String(20) | NOT NULL, CHECK `role IN ('owner','member')` |
| created_at | UTCDateTime | NOT NULL |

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
- Configuration: `EXPO_PUBLIC_API_BASE_URL` comes from `.env` and is not a secret, for example `https://home-server.<tailnet>.ts.net`. An `.env.example` is committed.
  - In production builds, an `http://` base URL is refused at start-up. Cleartext HTTP is allowed only in development builds, for a LAN IP.

```
smart-home-mobile-app/
  app.config.ts            # reads EXPO_PUBLIC_API_BASE_URL, android package, dev-client
  .env.example
  src/
    App.tsx                # QueryClientProvider + NavigationContainer + bootstrap
    config.ts              # apiBaseUrl, validated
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
- `authStore` (Zustand). It is not persisted itself; the token is persisted in keychain.
  - `status: 'booting' | 'signedOut' | 'signedIn'`
  - `token: string | null`
  - `bootstrap()`: reads the token from keychain and sets `signedIn` if one is found, otherwise `signedOut`.
  - `signIn(auth: AuthOut)`: saves the token to keychain, sets `token` and `status = 'signedIn'`, and seeds the `['me']` query with `{ user, homes: [home] }`.
  - `signOut()`: clears keychain, sets `token = null`, `status = 'signedOut'`, and runs `queryClient.clear()`.
- Server data goes through TanStack Query only. There is one query in stage 1: `['me']` → `GET /api/v1/me`, with `staleTime` of 5 minutes and `retry` of 2 for network errors and 0 for 4xx.
- The API client calls `authStore.signOut()` on any 401 from an authenticated request. Login and register 401s are handled by the form instead.

### Navigation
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

**Dashboard**
- Header: "Welcome, {user.name}" and the home name below it. A Logout button sits in the header.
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
- **Home isolation**: all home-scoped routes go through `get_home_membership`, and a non-member gets 404. A tester checks this with two users on day one.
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

---

## 11. Test plan headings
Backend (`smart-home-api/tests/`, pytest + httpx AsyncClient, temp SQLite file per test, migrated with Alembic):
1. Migrations: upgrade and downgrade on a fresh DB; WAL and foreign keys are on.
2. Security helpers: hash and verify, rehash, token generation length and entropy, hash stability.
3. Register: happy path (201 with user, home name and token that works on `/me`), field validation, the phone being optional or empty or invalid, password rules, duplicate email (including case), concurrent duplicate, `REGISTRATION_ENABLED=false`.
4. Login: happy path, wrong password, unknown email, inactive user (all with the identical body), email case-insensitivity, a new session for each login.
5. Logout: 204, then the same token gets 401 on `/me`; other sessions are unaffected; logout with a bad token gives 401.
6. Session lifetime: expiry, sliding touch throttle, absolute cap (use a frozen or injected clock).
7. `/me` and `/homes/{id}`: auth required; user B gets 404 on user A's home; an unknown UUID gives 404.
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

E2E (`smart-home-mobile-app/e2e/`, Maestro on an Android emulator against a local API):
1. Register a new user, land on the dashboard.
2. Kill and relaunch the app, which opens directly on the dashboard.
3. Log out, land on Login, and check the old token is rejected (API-level check by the tester).
4. Log in with a wrong password and see the generic message.
5. Register a duplicate email and see the clear error.
6. (2026-12-13) Register with Singapore selected and an 8-digit number, and land on the dashboard. Separately, enter a 9-digit number with India selected and see the length error under the phone field.

---

## 12. Later (noticed, not built now)
- Password reset by email (needs the email provider from the alerts stage).
- Edit profile and rename home. Invite family members (`home_members.role = member`).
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
