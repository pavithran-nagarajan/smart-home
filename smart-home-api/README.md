# smart-home-api

FastAPI backend for the smart home CCTV system. Requires Python 3.14. Stage 1 covers
registration, login, logout, `/me` and home membership (design 001).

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
  Cloudflare Tunnel. The mobile app refuses `http://` base URLs in production builds.
- Behind Cloudflare Tunnel every request appears to come from localhost, so set
  `TRUST_PROXY_HEADERS=true` there, otherwise all clients share one rate-limit bucket. Leave it
  `false` everywhere else, because the headers can be forged by anyone who reaches the API
  directly. Tailscale delivers real tailnet IPs, so it needs no change.
- Tokens are bearer secrets; HTTPS is what keeps them private in transit.

## API summary (all JSON, errors as `{"error": {"code", "message", "fields?"}}`)

| Method and path | Auth | Success |
| --- | --- | --- |
| `GET /health` | no | 200 |
| `POST /api/v1/auth/register` | no | 201, signed in straight away |
| `POST /api/v1/auth/login` | no | 200 |
| `POST /api/v1/auth/logout` | bearer | 204, revokes the token on the server |
| `GET /api/v1/me` | bearer | 200, user and homes |
| `GET /api/v1/homes/{home_id}` | bearer, member | 200, or 404 for non-members |

Send `Authorization: Bearer <access_token>`. Tokens are stored on the server only as SHA-256
hashes.

## Test and check

```
.venv\Scripts\ruff check .
.venv\Scripts\mypy app
.venv\Scripts\pytest -q
```
Tests use a temporary SQLite file per test, built with Alembic, and never touch `data/`.
