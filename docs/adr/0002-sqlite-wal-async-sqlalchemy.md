# 0002 SQLite in WAL mode through async SQLAlchemy 2 and Alembic

Date: 2026-12-12
Status: Accepted
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md)

## Context
The backend runs on one home machine (mini PC or Raspberry Pi 5) for one household. FastAPI endpoints are async, and later stages add an MQTT consumer and an alert worker that also write to the DB. SQLite allows only one writer at a time. We want a path to PostgreSQL that does not require rewriting queries.

## Decision
- Database: one SQLite file. The path comes from `DATABASE_URL` (default `sqlite+aiosqlite:///./data/smart_home.db`).
- Access: SQLAlchemy 2.x async (`create_async_engine`, `AsyncSession`, `aiosqlite` driver), with ORM models written in `Mapped[...]` style. No raw SQL and no SQLite-only functions.
- Every new connection runs these pragmas, set in a `connect` event listener on the sync engine:
  - `journal_mode=WAL`
  - `foreign_keys=ON`
  - `busy_timeout=5000`
  - `synchronous=NORMAL`
- Portable types only:
  - `sqlalchemy.Uuid` for primary keys.
  - `String(n)`, `Boolean` and `Integer`.
  - A shared `UTCDateTime` TypeDecorator that stores UTC and always returns timezone-aware datetimes. SQLite drops tzinfo, so this decorator is needed.
- `MetaData(naming_convention=...)` gives every constraint a deterministic name.
- Alembic uses the async template. `render_as_batch=True` makes ALTERs work on SQLite. Every migration has a working `downgrade()`.
- Migrations run manually (`alembic upgrade head`) or from the start-up script. The app does not auto-create tables.

## Consequences
- Setup is simple, needs no extra service, and the file is easy to back up.
- Only one writer at a time. `busy_timeout` together with short transactions is enough for one API process plus one worker. This limit must be raised again if the design adds several API instances or heavy concurrent writers (for example, high-rate MQTT ingestion).
- Async SQLite runs on a thread, so it adds small overhead. That is acceptable here.
- Scale-up path: change `DATABASE_URL` to `postgresql+asyncpg://...` and run the same Alembic migrations.
