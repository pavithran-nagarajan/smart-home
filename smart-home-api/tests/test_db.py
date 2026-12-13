from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import Column, DateTime, MetaData, String, Table, select, text
from sqlalchemy.exc import StatementError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

import app.db.session as session_mod
from app.db.base import Base, UTCDateTime
from app.db.session import create_engine, ensure_sqlite_dir, get_db, get_sessionmaker

events = Table(
    "t_events",
    MetaData(),
    Column("id", String(10), primary_key=True),
    Column("at", UTCDateTime, nullable=True),
)


@pytest.fixture
async def engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    eng = create_engine(f"sqlite+aiosqlite:///{tmp_path / 'sub' / 'test.db'}")
    yield eng
    await eng.dispose()


async def test_pragmas(engine: AsyncEngine) -> None:
    async with engine.connect() as conn:
        assert (await conn.execute(text("PRAGMA journal_mode"))).scalar_one() == "wal"
        assert (await conn.execute(text("PRAGMA foreign_keys"))).scalar_one() == 1
        assert (await conn.execute(text("PRAGMA busy_timeout"))).scalar_one() == 5000
        assert (await conn.execute(text("PRAGMA synchronous"))).scalar_one() == 1


async def test_data_dir_created(tmp_path: Path) -> None:
    target = tmp_path / "data" / "x.db"
    ensure_sqlite_dir(f"sqlite+aiosqlite:///{target}")
    assert target.parent.is_dir()
    ensure_sqlite_dir("sqlite+aiosqlite:///:memory:")


async def test_engine_creation_makes_dir(engine: AsyncEngine, tmp_path: Path) -> None:
    assert (tmp_path / "sub").is_dir()


async def test_utc_datetime_round_trip(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(events.metadata.create_all)
        local = datetime(2026, 12, 12, 15, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
        await conn.execute(events.insert().values(id="a", at=local))
        await conn.execute(events.insert().values(id="b", at=None))
        a = (await conn.execute(select(events.c.at).where(events.c.id == "a"))).scalar_one()
        b = (await conn.execute(select(events.c.at).where(events.c.id == "b"))).scalar_one()
    assert a.tzinfo is not None
    assert a.utcoffset() == timedelta(0)
    assert a == local
    assert a == datetime(2026, 12, 12, 10, 0, tzinfo=UTC)
    assert b is None


async def test_utc_datetime_rejects_naive(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(events.metadata.create_all)
    async with engine.begin() as conn:
        with pytest.raises(StatementError) as exc:
            await conn.execute(events.insert().values(id="n", at=datetime(2026, 1, 1)))
    assert isinstance(exc.value.orig, ValueError)


async def test_base_naming_convention() -> None:
    assert Base.metadata.naming_convention["uq"] == "uq_%(table_name)s_%(column_0_name)s"
    assert DateTime  # keep import used


async def test_get_db_yields_session(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'g' / 'g.db'}")
    from app.core.config import get_settings

    get_settings.cache_clear()
    session_mod.get_engine.cache_clear()
    get_sessionmaker.cache_clear()
    try:
        gen = get_db()
        session = await anext(gen)
        assert isinstance(session, AsyncSession)
        assert (await session.execute(text("SELECT 1"))).scalar_one() == 1
        await gen.aclose()
        assert (tmp_path / "g").is_dir()
    finally:
        await session_mod.get_engine().dispose()
        get_settings.cache_clear()
        session_mod.get_engine.cache_clear()
        get_sessionmaker.cache_clear()
