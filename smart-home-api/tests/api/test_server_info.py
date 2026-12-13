import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

import app.db.session as session_mod
from app.main import create_app


@pytest.fixture
def fresh_engine_caches() -> AsyncIterator[None]:
    session_mod.get_engine.cache_clear()
    session_mod.get_sessionmaker.cache_clear()
    yield
    session_mod.get_engine.cache_clear()
    session_mod.get_sessionmaker.cache_clear()


async def _client(app_: object) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app_), base_url="http://t")  # type: ignore[arg-type]


async def test_server_info(db_engine: AsyncEngine, fresh_engine_caches: None) -> None:
    app_ = create_app()
    async with app_.router.lifespan_context(app_), await _client(app_) as c:
        r = await c.get("/api/v1/server-info")
        async with db_engine.connect() as conn:
            stored = (
                await conn.execute(text("SELECT server_id FROM server_settings"))
            ).scalar_one()
    await session_mod.get_engine().dispose()
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"product", "api_version", "server_id"}
    assert body["product"] == "smart-home-server"
    assert body["api_version"] == 1
    assert uuid.UUID(body["server_id"]) == uuid.UUID(stored)
    assert r.headers["cache-control"] == "no-store"
    assert "www-authenticate" not in r.headers


async def test_server_info_stable_across_instances_and_leaks_nothing(
    api: httpx.AsyncClient, fresh_engine_caches: None
) -> None:
    ids = []
    for _ in range(2):
        session_mod.get_engine.cache_clear()
        app_ = create_app()
        async with app_.router.lifespan_context(app_), await _client(app_) as c:
            r = await c.get("/api/v1/server-info")
        await session_mod.get_engine().dispose()
        ids.append(r.json()["server_id"])
    assert ids[0] == ids[1]
    # after someone registers, the answer still has no home name or user data
    reg = await api.post(
        "/api/v1/auth/register",
        json={"name": "Priya Sharma", "email": "priya@example.com", "password": "a-long-password"},
    )
    assert reg.status_code == 201
    assert "Priya" not in r.text
    assert "version" not in r.json()


async def test_server_info_not_rate_limited_and_no_auth(
    db_engine: AsyncEngine, fresh_engine_caches: None
) -> None:
    app_ = create_app()
    async with app_.router.lifespan_context(app_), await _client(app_) as c:
        codes = {(await c.get("/api/v1/server-info")).status_code for _ in range(60)}
    await session_mod.get_engine().dispose()
    assert codes == {200}


async def test_health_unchanged(client: httpx.AsyncClient) -> None:
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


async def test_startup_fails_when_settings_row_missing(
    db_engine: AsyncEngine, fresh_engine_caches: None
) -> None:
    from app.services.server_service import ServerSettingsMissingError

    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM server_settings"))
    app_ = create_app()
    try:
        with pytest.raises(ServerSettingsMissingError, match="alembic upgrade head"):
            async with app_.router.lifespan_context(app_):
                pass
    finally:
        await session_mod.get_engine().dispose()
