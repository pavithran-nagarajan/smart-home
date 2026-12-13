from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

import app.db.session as session_mod
from app.core.config import get_settings
from app.db.migrations_check import MigrationsNotAppliedError, ensure_migrated
from app.db.session import create_engine
from app.main import create_app


async def test_ensure_migrated_ok(db_engine: AsyncEngine) -> None:
    await ensure_migrated(db_engine)


async def test_ensure_migrated_fails_on_empty_db(tmp_path: Path) -> None:
    engine = create_engine(f"sqlite+aiosqlite:///{tmp_path / 'empty.db'}")
    try:
        with pytest.raises(MigrationsNotAppliedError, match="alembic upgrade head"):
            await ensure_migrated(engine)
    finally:
        await engine.dispose()


async def test_ensure_migrated_fails_on_old_revision(db_engine: AsyncEngine) -> None:
    from sqlalchemy import text

    async with db_engine.begin() as conn:
        await conn.execute(text("UPDATE alembic_version SET version_num = 'old'"))
    with pytest.raises(MigrationsNotAppliedError, match="old"):
        await ensure_migrated(db_engine)


@pytest.fixture
def fresh_engine_caches() -> None:
    get_settings.cache_clear()
    session_mod.get_engine.cache_clear()
    session_mod.get_sessionmaker.cache_clear()


async def test_app_startup_refuses_unmigrated_db(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fresh_engine_caches: None
) -> None:
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'u' / 'u.db'}")
    get_settings.cache_clear()
    try:
        app = create_app()
        with pytest.raises(MigrationsNotAppliedError, match="alembic upgrade head"):
            async with app.router.lifespan_context(app):
                pass
    finally:
        await session_mod.get_engine().dispose()
        get_settings.cache_clear()
        session_mod.get_engine.cache_clear()
        session_mod.get_sessionmaker.cache_clear()


async def test_app_startup_ok_when_migrated(db_url: str, fresh_engine_caches: None) -> None:
    try:
        app = create_app()
        async with app.router.lifespan_context(app):
            pass
    finally:
        await session_mod.get_engine().dispose()
        session_mod.get_engine.cache_clear()
        session_mod.get_sessionmaker.cache_clear()
