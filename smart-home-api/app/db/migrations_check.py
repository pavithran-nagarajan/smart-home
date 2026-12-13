"""Start-up guard: refuse to run against a database that is not migrated to head."""

from pathlib import Path

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.ext.asyncio import AsyncEngine

_ROOT = Path(__file__).resolve().parents[2]

NOT_MIGRATED_HINT = "Database is not up to date. Run `alembic upgrade head` and start again."


class MigrationsNotAppliedError(RuntimeError):
    pass


def expected_head() -> str | None:
    cfg = Config(str(_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(_ROOT / "alembic"))
    return ScriptDirectory.from_config(cfg).get_current_head()


async def ensure_migrated(engine: AsyncEngine) -> None:
    """Raise MigrationsNotAppliedError unless the DB is at the latest Alembic revision."""
    async with engine.connect() as conn:
        current = await conn.run_sync(
            lambda sync_conn: MigrationContext.configure(sync_conn).get_current_revision()
        )
    head = expected_head()
    if current != head:
        found = current or "none"
        raise MigrationsNotAppliedError(
            f"{NOT_MIGRATED_HINT} (database revision: {found}, expected: {head})"
        )
