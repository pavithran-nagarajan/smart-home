import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

import app.models  # noqa: F401
from app.core.config import get_settings
from app.db.base import Base
from tests.conftest import alembic_config

NOW = datetime(2026, 12, 13, tzinfo=UTC).isoformat()


def _schema(conn: Connection) -> dict[str, object]:
    insp = inspect(conn)
    out: dict[str, object] = {"tables": sorted(insp.get_table_names())}
    for t in ("users", "homes", "home_members", "sessions"):
        out[t] = {
            "cols": {c["name"]: (str(c["type"]), c["nullable"]) for c in insp.get_columns(t)},
            "pk": insp.get_pk_constraint(t),
            "fks": insp.get_foreign_keys(t),
            "uqs": insp.get_unique_constraints(t),
            "cks": insp.get_check_constraints(t),
            "ix": insp.get_indexes(t),
        }
    return out


async def test_tables_match_design(db_engine: AsyncEngine) -> None:
    async with db_engine.connect() as conn:
        s = await conn.run_sync(_schema)
    assert s["tables"] == ["alembic_version", "home_members", "homes", "sessions", "users"]
    users = s["users"]
    assert isinstance(users, dict)
    assert users["cols"]["email"] == ("VARCHAR(254)", False)
    assert users["cols"]["phone"] == ("VARCHAR(20)", True)
    assert [u["name"] for u in users["uqs"]] == ["uq_users_email"]

    hm = s["home_members"]
    assert isinstance(hm, dict)
    assert hm["pk"]["constrained_columns"] == ["home_id", "user_id"]
    assert {(f["referred_table"], f["options"]["ondelete"]) for f in hm["fks"]} == {
        ("homes", "CASCADE"),
        ("users", "CASCADE"),
    }
    assert [c["name"] for c in hm["cks"]] == ["ck_home_members_role_valid"]
    assert [i["name"] for i in hm["ix"]] == ["ix_home_members_user_id"]

    ses = s["sessions"]
    assert isinstance(ses, dict)
    assert [u["name"] for u in ses["uqs"]] == ["uq_sessions_token_hash"]
    assert [i["name"] for i in ses["ix"]] == ["ix_sessions_user_id"]
    assert ses["cols"]["revoked_at"][1] is True
    assert ses["cols"]["user_agent"] == ("VARCHAR(255)", True)
    assert {f["options"]["ondelete"] for f in ses["fks"]} == {"CASCADE"}


async def test_pragmas_after_upgrade(db_engine: AsyncEngine) -> None:
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("PRAGMA journal_mode"))).scalar_one() == "wal"
        assert (await conn.execute(text("PRAGMA foreign_keys"))).scalar_one() == 1


async def test_no_drift_between_models_and_migration(db_engine: AsyncEngine) -> None:
    def diff(conn: Connection) -> list[object]:
        ctx = MigrationContext.configure(conn, opts={"compare_type": True, "render_as_batch": True})
        return list(compare_metadata(ctx, Base.metadata))

    async with db_engine.connect() as conn:
        assert await conn.run_sync(diff) == []


async def test_role_check_and_cascade(db_engine: AsyncEngine) -> None:
    uid, hid = str(uuid.uuid4()).replace("-", ""), str(uuid.uuid4()).replace("-", "")
    async with db_engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO users VALUES (:i,'A','a@x.test',NULL,'h',1,:n,:n)"),
            {"i": uid, "n": NOW},
        )
        await conn.execute(text("INSERT INTO homes VALUES (:i,'H',:n,:n)"), {"i": hid, "n": NOW})
        await conn.execute(
            text("INSERT INTO home_members VALUES (:h,:u,'owner',:n)"),
            {"h": hid, "u": uid, "n": NOW},
        )
    async with db_engine.begin() as conn:
        with pytest.raises(IntegrityError):
            await conn.execute(
                text("UPDATE home_members SET role='admin'"),
            )
    async with db_engine.begin() as conn:
        with pytest.raises(IntegrityError):  # FK enforced
            await conn.execute(
                text("INSERT INTO home_members VALUES (:h,:u,'member',:n)"),
                {"h": "0" * 32, "u": uid, "n": NOW},
            )
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users"))
        count = (await conn.execute(text("SELECT count(*) FROM home_members"))).scalar_one()
    assert count == 0


def test_downgrade_and_reupgrade(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import sqlite3

    db = tmp_path / "m.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db}")
    get_settings.cache_clear()
    cfg = alembic_config()

    def tables() -> set[str]:
        con = sqlite3.connect(db)
        try:
            rows = con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        finally:
            con.close()
        return {r[0] for r in rows}

    try:
        command.upgrade(cfg, "head")
        assert {"users", "homes", "home_members", "sessions"} <= tables()
        command.downgrade(cfg, "base")
        assert tables() <= {"alembic_version"}
        command.upgrade(cfg, "head")
        assert "sessions" in tables()
    finally:
        get_settings.cache_clear()
