"""The household lock (ADR 0007): first write, bumps the counter, 503 when the wait runs out."""

import sqlite3
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db import session as session_module
from app.db.session import create_engine, get_db
from app.main import create_app
from app.models import HomeMember, ServerSettings, User
from app.services import member_service
from app.services.server_service import ServerSettingsMissingError, registration_state
from tests.api.conftest import REGISTER_BODY
from tests.conftest import ROOT


async def test_lock_bumps_members_version_each_time(db: AsyncSession) -> None:
    async def version() -> int:
        return (await db.execute(select(ServerSettings.members_version))).scalar_one()

    assert await version() == 0
    await member_service.lock_household(db)
    await db.commit()
    await member_service.lock_household(db)
    await db.commit()
    assert await version() == 2


async def test_lock_without_settings_row_raises(db: AsyncSession) -> None:
    await db.execute(ServerSettings.__table__.delete())  # type: ignore[attr-defined]
    await db.commit()
    with pytest.raises(ServerSettingsMissingError):
        await member_service.lock_household(db)


async def test_count_owners(db: AsyncSession) -> None:
    assert await member_service.count_owners(db) == 0


async def test_registration_state_combines_env_and_switch(db: AsyncSession) -> None:
    row = (await db.execute(select(ServerSettings))).scalar_one()
    assert registration_state(Settings(registration_enabled=True), row) == (True, False)
    assert registration_state(Settings(registration_enabled=False), row) == (False, True)
    await db.execute(update(ServerSettings).values(registration_open=False))
    await db.commit()
    row = (
        await db.execute(select(ServerSettings).execution_options(populate_existing=True))
    ).scalar_one()
    assert registration_state(Settings(registration_enabled=True), row) == (False, False)
    assert registration_state(Settings(registration_enabled=False), row) == (False, True)


@pytest.fixture
async def short_wait_api(
    db_url: str, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[tuple[httpx.AsyncClient, AsyncEngine]]:
    monkeypatch.setattr(session_module, "BUSY_TIMEOUT_MS", 100)
    engine = create_engine(db_url)
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def _db() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app = create_app()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: Settings()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c, engine
    await engine.dispose()


async def test_lock_wait_timeout_gives_503_and_leaves_no_rows(
    short_wait_api: tuple[httpx.AsyncClient, AsyncEngine], db_url: str
) -> None:
    client, engine = short_wait_api
    path = db_url.split("///", 1)[1]
    holder = sqlite3.connect(path, isolation_level=None)
    holder.execute("BEGIN IMMEDIATE")  # another writer holds the database write lock
    try:
        r = await client.post("/api/v1/auth/register", json=REGISTER_BODY)
    finally:
        holder.execute("ROLLBACK")
        holder.close()
    assert r.status_code == 503
    assert r.json() == {
        "error": {"code": "service_unavailable", "message": "Server is busy, try again."}
    }
    async with async_sessionmaker(engine)() as s:
        assert (await s.execute(select(func.count()).select_from(User))).scalar_one() == 0
        assert (await s.execute(select(func.count()).select_from(HomeMember))).scalar_one() == 0
        assert (await s.execute(select(ServerSettings.members_version))).scalar_one() == 0
    # and the server works again once the lock is free
    ok = await client.post("/api/v1/auth/register", json=REGISTER_BODY)
    assert ok.status_code == 201


def test_no_savepoint_logic_left_in_app() -> None:
    for py in (ROOT / "app").rglob("*.py"):
        assert "begin_nested" not in py.read_text(encoding="utf-8"), py
