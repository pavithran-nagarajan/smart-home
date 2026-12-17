"""Extra checks for requirement 004 (sessions never expire), written by the tester."""

import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core import clock
from app.core.config import Settings
from app.models import Session
from tests.api.conftest import bearer, register_user

START = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)


@pytest.fixture
def fake_now() -> dict[str, datetime]:
    t = {"now": START}
    clock.set_clock(lambda: t["now"])
    yield t  # type: ignore[misc]
    clock.reset_clock()


async def _rows(engine: AsyncEngine) -> list[Session]:
    async with async_sessionmaker(engine)() as s:
        return list((await s.execute(select(Session))).scalars())


async def test_login_after_register_gives_two_independent_null_sessions(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    reg = await register_user(api)
    r = await api.post(
        "/api/v1/auth/login", json={"email": "priya@example.com", "password": "a-long-password"}
    )
    assert r.status_code == 200
    assert r.json()["expires_at"] is None
    rows = await _rows(db_engine)
    assert len(rows) == 2
    assert all(row.expires_at is None for row in rows)
    # logging out one leaves the other alive
    assert (
        await api.post("/api/v1/auth/logout", headers=bearer(reg["access_token"]))
    ).status_code == 204
    assert (
        await api.get("/api/v1/me", headers=bearer(r.json()["access_token"]))
    ).status_code == 200


async def test_null_session_works_after_30_years_and_never_gets_a_date(
    api: httpx.AsyncClient, db_engine: AsyncEngine, fake_now: dict[str, datetime]
) -> None:
    reg = await register_user(api)
    for years in (1, 10, 30):
        fake_now["now"] = START + timedelta(days=365 * years)
        r = await api.get("/api/v1/me", headers=bearer(reg["access_token"]))
        assert r.status_code == 200
    (row,) = await _rows(db_engine)
    assert row.expires_at is None
    assert row.last_used_at > START


async def test_owner_removing_a_member_ends_the_members_null_session(
    api: httpx.AsyncClient,
) -> None:
    owner = await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    uid = member["user"]["id"]  # type: ignore[index]
    assert (await api.get("/api/v1/me", headers=bearer(member["access_token"]))).status_code == 200
    r = await api.delete(f"/api/v1/members/{uid}", headers=bearer(owner["access_token"]))
    assert r.status_code == 204
    assert (await api.get("/api/v1/me", headers=bearer(member["access_token"]))).status_code == 401


async def test_own_account_delete_ends_null_session(api: httpx.AsyncClient) -> None:
    await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    r = await api.post(
        "/api/v1/me/delete",
        json={"password": "a-long-password"},
        headers=bearer(member["access_token"]),
    )
    assert r.status_code == 204
    assert (await api.get("/api/v1/me", headers=bearer(member["access_token"]))).status_code == 401


async def test_dated_row_is_ended_exactly_at_its_date_and_not_revived_by_use(
    api: httpx.AsyncClient, db_engine: AsyncEngine, fake_now: dict[str, datetime]
) -> None:
    reg = await register_user(api)
    end = START + timedelta(days=1)
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(update(Session).values(expires_at=end))
        await s.commit()
    fake_now["now"] = end - timedelta(seconds=1)
    assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 200
    (row,) = await _rows(db_engine)
    assert row.expires_at == end  # a dated row is never extended
    fake_now["now"] = end
    assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 401


async def test_revoked_null_session_stays_ended(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    reg = await register_user(api)
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(update(Session).values(revoked_at=datetime.now(UTC)))
        await s.commit()
    assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 401


async def test_openapi_expires_at_is_nullable(api: httpx.AsyncClient) -> None:
    spec = (await api.get("/openapi.json")).json()
    prop = spec["components"]["schemas"]["AuthOut"]["properties"]["expires_at"]
    assert {"type": "null"} in prop.get("anyOf", [])
    assert "expires_at" not in spec["components"]["schemas"]["AuthOut"].get("required", [])


def test_old_env_file_with_session_days_is_ignored(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = tmp_path / ".env"
    env.write_text("SESSION_IDLE_DAYS=1\nSESSION_MAX_DAYS=2\nREGISTRATION_ENABLED=false\n")
    monkeypatch.chdir(tmp_path)
    s = Settings(_env_file=env)  # type: ignore[call-arg]
    assert s.registration_enabled is False  # the file was read
    assert not hasattr(s, "session_idle_days")
    assert not hasattr(s, "session_max_days")


def test_migration_0004_upgrade_downgrade_with_many_rows_keeps_pragmas(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from alembic import command

    from app.core.config import get_settings
    from tests.conftest import alembic_config

    db = tmp_path / "m.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db}")
    get_settings.cache_clear()
    try:
        command.upgrade(alembic_config(), "0003_multiple_owners")
        ts = "2026-12-01 10:00:00.000000"
        past = "2020-01-01 00:00:00.000000"
        con = sqlite3.connect(db)
        con.execute("INSERT INTO users VALUES ('u1','A','a@x.test',NULL,'h',1,?,?)", (ts, ts))
        con.execute("INSERT INTO home_members VALUES ('u1','owner',?)", (ts,))
        far = "2999-01-01 00:00:00.000000"
        for i in range(50):
            exp = (far, past)[i % 2]
            con.execute(
                "INSERT INTO sessions VALUES (?,?,?,NULL,?,?,?,NULL)",
                (f"s{i}", "u1", f"{i:064d}", ts, ts, exp),
            )
        con.commit()
        con.close()
        command.upgrade(alembic_config(), "head")
        con = sqlite3.connect(db)
        assert con.execute("SELECT count(*) FROM sessions WHERE expires_at IS NULL").fetchone() == (
            25,
        )
        assert con.execute(
            "SELECT count(*) FROM sessions WHERE expires_at = ?", (past,)
        ).fetchone() == (25,)
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
        assert con.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        con.close()
        command.downgrade(alembic_config(), "0003_multiple_owners")
        con = sqlite3.connect(db)
        assert con.execute("SELECT count(*) FROM sessions WHERE expires_at IS NULL").fetchone() == (
            0,
        )
        notnull = [r for r in con.execute("PRAGMA table_info(sessions)") if r[1] == "expires_at"]
        assert notnull[0][3] == 1
        con.close()
        command.upgrade(alembic_config(), "head")
    finally:
        get_settings.cache_clear()
