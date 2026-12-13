# smart-home-api

FastAPI backend for the smart home CCTV system. Requires Python 3.14. Stage 1 covers
registration, login, logout, `/me` and household membership (design 001). One server is one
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
the family, then set `REGISTRATION_ENABLED=false` and restart.

## Configuration

Set in the environment or in `.env` (see `.env.example`).

| Name | Default | Notes |
| --- | --- | --- |
| `APP_ENV` | `development` | `development`, `production` or `test` |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/smart_home.db` | |
| `REGISTRATION_ENABLED` | `true` | See below |
| `SESSION_IDLE_DAYS` | `30` | Sliding idle lifetime of a login |
| `SESSION_MAX_DAYS` | `180` | Absolute cap, after which the user must log in again |
| `SESSION_TOUCH_INTERVAL_MINUTES` | `60` | Throttles `last_used_at` writes |
| `AUTH_RATE_LIMIT_PER_MINUTE` | `20` | Per client IP, across register, login and logout |
| `LOGIN_FAILS_PER_EMAIL` | `5` | Failed logins per email per 15 minutes before 429 |
| `TRUST_PROXY_HEADERS` | `false` | Read the client IP from `CF-Connecting-IP` / `X-Forwarded-For` |
| `LOG_LEVEL` | `INFO` | |

### REGISTRATION_ENABLED

Registration is open by default so every household member can create an account. Once everyone
is registered, set `REGISTRATION_ENABLED=false` in `.env` and restart. `POST /api/v1/auth/register`
then returns `403 registration_disabled`; login and existing sessions keep working. It does not
close by itself after the first user.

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
| `POST /api/v1/auth/register` | no | 201, signed in straight away |
| `POST /api/v1/auth/login` | no | 200 |
| `POST /api/v1/auth/logout` | bearer | 204, revokes the token on the server |
| `GET /api/v1/me` | bearer | 200, `user` and `home` (`server_id`, `name`, `role`) |

Send `Authorization: Bearer <access_token>`. Tokens are stored on the server only as SHA-256
hashes.

## Test and check

```
.venv\Scripts\ruff check .
.venv\Scripts\mypy app
.venv\Scripts\pytest -q
```
Tests use a temporary SQLite file per test, built with Alembic, and never touch `data/`.
