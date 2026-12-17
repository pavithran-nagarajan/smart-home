# smart-home-api

FastAPI backend for the smart home CCTV system. Requires Python 3.14. Stage 1 covers
registration, login, logout, `/me` and household membership (design 001); stage 2 adds user
management: several owners, members, account deletion and a registration switch (design 002). One server is one
home (ADR 0005): there is no home id anywhere in the API.

Tools are called straight from the virtualenv (`.venv\Scripts\<tool>` on Windows,
`.venv/bin/<tool>` on Linux/macOS), so you never need to activate it. This matters on Windows
because PowerShell often blocks `Activate.ps1`. If you do want to activate it in PowerShell:
`.venv\Scripts\Activate.ps1`; in Git Bash: `source .venv/Scripts/activate`.

## Setup

Windows (PowerShell), from the `smart-home-api` folder:
```
python -m venv .venv
.venv\Scripts\pip install -e ".[dev]"
copy .env.example .env
.venv\Scripts\alembic upgrade head
.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Linux / macOS:
```
python3.14 -m venv .venv
.venv/bin/pip install -e ".[dev]"
cp .env.example .env
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Check: `GET http://127.0.0.1:8000/health` returns `{"status":"ok"}`. Interactive API docs are at
`/docs`.

`.env` is git-ignored. Every setting is listed in `.env.example` with its default; no real
secrets belong in either file.

## Run script

`scripts\start.cmd` (Windows, works from PowerShell and cmd) or `scripts/start.sh` (Linux, macOS,
Git Bash) applies pending migrations and then starts uvicorn. Override the bind address with the
`HOST` and `PORT` environment variables (default `127.0.0.1:8000`).

PowerShell: `.\scripts\start.cmd`

## Migrate

The app never creates tables itself. Apply migrations before the first start and after every
update:
```
.venv\Scripts\alembic upgrade head
```
Other useful commands: `alembic current`, `alembic downgrade -1`, `alembic check` (reports model
changes that have no migration). Schema changes always go in a new file under
`alembic/versions/`; never edit an existing migration.

On start-up the app compares the database revision with the latest migration. If they differ, it
refuses to start with the message "Database is not up to date. Run alembic upgrade head and start again."

The default database is `data/smart_home.db` (SQLite, WAL mode). The `data/` folder is created if
missing and is git-ignored. Back up the `.db` file (and its `-wal` file) while the API is stopped.

## Upgrading to 0002 (one server is one home)

Migration `0002_server_is_home` drops the `homes` table, keys `home_members` by user and adds
the one-row `server_settings` table. The earliest owner stays `owner`, everybody else becomes a
`member`, and the owner's home id and name carry over (`server_id` = the old home id). Do this
once, in this order:

1. Stop the API.
2. Back up the database: copy `data/smart_home.db` together with its `-wal` and `-shm` files, or run
   `sqlite3 data/smart_home.db ".backup data/smart_home.pre-0002.db"`.
3. `.venv\Scripts\alembic upgrade head`
4. Check: `alembic current` shows `0002_server_is_home`, and signing in with the existing account
   still works and shows the same home name.

`alembic downgrade -1` returns to the old layout: one home holding every member.

## Upgrading to 0003 (several owners, registration switch)

Migration `0003_multiple_owners` drops the "one owner only" index and adds two columns to
`server_settings` (`registration_open`, `members_version`). No rows change: everybody keeps their
role, and registration stays exactly as open or closed as before. Do this once, in this order:

1. Stop the API.
2. Back up the database: copy `data/smart_home.db` together with its `-wal` and `-shm` files, or run
   `sqlite3 data/smart_home.db ".backup data/smart_home.pre-0003.db"`.
3. `.venv\Scripts\alembic upgrade head`
4. Check: `alembic current` shows `0003_multiple_owners`, and the existing account still signs in
   as owner.

`alembic downgrade -1` restores the "one owner" rule. If there are several owners, the earliest
one stays owner and the others become members (a warning lists their ids). If registration was
switched off in the app, a warning tells you to set `REGISTRATION_ENABLED=false` before starting
the older server, otherwise registration would be open there.

## Upgrading to 0004 (sign-ins never expire)

Migration `0004_sessions_never_expire` makes `sessions.expires_at` nullable (NULL means "does not
expire") and sets it to NULL on every session that is neither revoked nor already expired. Sessions
that had already expired stay ended. Do this once, in this order:

1. Stop the API.
2. Back up the database: copy `data/smart_home.db` together with its `-wal` and `-shm` files, or run
   `sqlite3 data/smart_home.db ".backup data/smart_home.pre-0004.db"`.
3. `.venv\Scripts\alembic upgrade head` (it logs how many sessions stopped expiring).
4. Check: `alembic current` shows `0004_sessions_never_expire`, and the phone is still signed in.

`alembic downgrade -1` gives every non-expiring session a date 30 days ahead and restores NOT NULL.
Sessions older than 180 days end at their next request on the older server.

## Sign-ins

A sign-in lasts until the person logs out, removes the server in the app, deletes their account, an
owner deletes their account, or the app signs out of every saved server because the phone's
fingerprints or screen lock were removed while the app lock was on. There is no time limit and no
idle limit. `expires_at` in the login and register responses is always `null`. `last_used_at` is
still updated (at most once per `SESSION_TOUCH_INTERVAL_MINUTES`).

A copied token works until it is revoked, so keep the app lock on and treat a lost phone seriously.

### Lost phone

Until "sign out all devices" exists, on the server machine (the API may be running or stopped):

```
sqlite3 data/smart_home.db "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'person@example.com');"
```

This signs that person out on every phone: their next request gets 401. Alternatively an owner can
delete a lost member's account on the Members page; the person then registers again and signs in on
their other phones.

## Who can register

Use the **Registration** switch on the Members page of the app (owners only). It is stored in the
database, so it survives restarts. Leave `REGISTRATION_ENABLED=true` for that.

`REGISTRATION_ENABLED=false` is a lock: registration stays closed whatever the switch says, the
app shows the switch as locked, and `PUT /api/v1/server/registration` answers
`409 registration_locked`. Use it only if nobody should ever be able to create an account from
outside.

If no owner can reach the switch any more (for example the only owner forgot their password) and
registration is off, open it again by hand while the API is stopped:
```
sqlite3 data/smart_home.db "UPDATE server_settings SET registration_open = 1 WHERE id = 1;"
```

## Several owners

- A home can have two or more owners. The first account on a server is its owner; later accounts
  are members.
- An owner can make a member an owner, and can step down to member while another owner remains.
- Nobody can demote or delete another owner. Only that owner can step down or delete themselves.
- An owner can delete a member's account. The person is signed out on every device at once and
  their account is removed for good.
- Everyone can edit their own name, email and phone (`PATCH /api/v1/me`). Changing the email needs the current password (wrong ones count against the same per-email budget as login); your sessions, and your other phones' sessions, stay signed in. Owners rename the home with `PATCH /api/v1/home`. The request body of `PATCH /me` is never logged (it may hold a password).
- Anyone can delete their own account with their password (`POST /api/v1/me/delete`), except the
  last owner: a home always keeps at least one owner.
- Every rule is enforced by the server, in one place, under a database lock, so two people acting
  at the same moment cannot leave the home without an owner.
- A deleted person's email is free again. While registration is on they can create a new account,
  which joins as a member.

## Connecting the app

The app has no built-in server address. On first open, type your server's address on the server
page and tap "Register my server". Use one of:

- The LAN address and port on the home Wi-Fi, for example `192.168.1.20:8000` (the server must
  listen on that interface, so start it with `--host 0.0.0.0` on a trusted home network).
- A Tailscale name or `100.x.y.z` address, for example `homeserver.tailnet-abc.ts.net`.
- An `https://` URL from a tunnel or domain, for example `https://home.example.com`.

`http://` is accepted only for home-network and Tailscale addresses; everything else needs
`https://`. A DNS name that points at a private IP counts as public, so type the IP instead.

The first account to register on a server becomes its owner, every later account joins the same
home as a member. So: register the owner on the home Wi-Fi before turning on any tunnel, register
the family, then turn the Registration switch off in the app (Members page).

## Configuration

Set in the environment or in `.env` (see `.env.example`).

| Name | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `development` | `development`, `production` or `test` |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/smart_home.db` | |
| `REGISTRATION_ENABLED` | `true` | See below |
| `SESSION_TOUCH_INTERVAL_MINUTES` | `60` | Throttles `last_used_at` writes (sign-ins never expire; see "Sign-ins") |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `20` | Per client IP, across register, login and logout |
| `LOGIN_FAILS_PER_EMAIL` | `5` | Failed logins per email per 15 minutes before 429 (wrong passwords on Delete my account count too) |
| `MEMBER_ACTIONS_PER_MINUTE` | `30` | Per signed-in user, across role changes, deletions, the registration switch and Delete my account |
| `TRUST_PROXY_HEADERS` | `false` | Read the client IP from `CF-Connecting-IP` / `X-Forwarded-For` |
| `LOG_LEVEL` | `INFO` | |

An old `.env` that still sets `SESSION_IDLE_DAYS` or `SESSION_MAX_DAYS` keeps working: both are
ignored.

### REGISTRATION_ENABLED

Registration is open by default so every household member can create an account. The owners'
switch in the app turns it off and on (see "Who can register"). `REGISTRATION_ENABLED=false` in
`.env` (plus a restart) locks it closed whatever the switch says. When registration is closed,
`POST /api/v1/auth/register` returns `403 registration_disabled` ("Registration is closed on this
server."); login and existing sessions keep working. It does not close by itself after the first
user.

### HTTPS and tunnel

The API speaks plain HTTP and must not be exposed directly to the internet. Production
expectations:

- Bind to localhost or to the tailnet interface only (`--host 127.0.0.1`), and open no router
  ports.
- Put a tunnel in front that terminates HTTPS: Tailscale (for example `tailscale serve`) or a
  Cloudflare Tunnel. The app only allows `http://` to home-network and Tailscale addresses.
- Behind Cloudflare Tunnel every request appears to come from localhost, so set
  `TRUST_PROXY_HEADERS=true` there, otherwise all clients share one rate-limit bucket. Leave it
  `false` everywhere else, because the headers can be forged by anyone who reaches the API
  directly. Tailscale delivers real tailnet IPs, so it needs no change.
- Tokens are bearer secrets; HTTPS is what keeps them private in transit.

## API summary (all JSON, errors as `{"error": {"code", "message", "fields?"}}`)

| Method and path | Auth | Success |
| --- | --- | --- |
| `GET /health` | no | 200, liveness only |
| `GET /api/v1/server-info` | no | 200 `{product, api_version, server_id}`; what the app's "Register my server" checks |
| `POST /api/v1/auth/register` | no | 201, signed in straight away; 403 `registration_disabled` ("Registration is closed on this server.") when closed |
| `POST /api/v1/auth/login` | no | 200 |
| `POST /api/v1/auth/logout` | bearer | 204, revokes the token on the server |
| `GET /api/v1/me` | bearer | 200, `user` and `home` (`server_id`, `name`, `role`) |
| `PATCH /api/v1/me` | bearer | 200 like `GET /me`; body with any of `name`, `email`, `phone` (null or "" removes it), `current_password`. An email change needs `current_password`: 422 on `current_password` when missing, 403 `wrong_password`, 409 `email_taken` |
| `PATCH /api/v1/home` | owner | 200 `{server_id, name, role}`, body `{name}`; 403 `forbidden` for members |
| `POST /api/v1/me/delete` | bearer | 204, body `{password}`; deletes your own account. 403 `wrong_password`, 409 `last_owner` |
| `GET /api/v1/members` | owner | 200, everyone in the home with the `actions` you may take on each |
| `PATCH /api/v1/members/{user_id}` | owner | 200, body `{role}`; make a member an owner, or step yourself down |
| `DELETE /api/v1/members/{user_id}` | owner | 204, deletes a member's account |
| `GET /api/v1/server/registration` | owner | 200 `{open, locked}` |
| `PUT /api/v1/server/registration` | owner | 200, body `{open}`; 409 `registration_locked` when `REGISTRATION_ENABLED=false` |
| `GET /api/v1/auth/registration` | no | 200 `{open}`; the Register screen asks this before showing the form |

Send `Authorization: Bearer <access_token>`. Tokens are stored on the server only as SHA-256
hashes.

## Test and check

```
.venv\Scripts\ruff check .
.venv\Scripts\mypy app
.venv\Scripts\pytest -q
```
Tests use a temporary SQLite file per test, built with Alembic, and never touch `data/`.
