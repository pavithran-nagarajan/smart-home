import sqlite3
import uuid
from collections.abc import Iterator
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
    for t in ("users", "home_members", "server_settings", "sessions"):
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
    assert s["tables"] == [
        "alembic_version",
        "home_members",
        "server_settings",
        "sessions",
        "users",
    ]
    users = s["users"]
    assert isinstance(users, dict)
    assert users["cols"]["email"] == ("VARCHAR(254)", False)
    assert users["cols"]["phone"] == ("VARCHAR(20)", True)
    assert [u["name"] for u in users["uqs"]] == ["uq_users_email"]

    hm = s["home_members"]
    assert isinstance(hm, dict)
    assert hm["pk"]["constrained_columns"] == ["user_id"]
    assert set(hm["cols"]) == {"user_id", "role", "created_at"}
    assert [(f["referred_table"], f["options"]["ondelete"]) for f in hm["fks"]] == [
        ("users", "CASCADE")
    ]
    assert [c["name"] for c in hm["cks"]] == ["ck_home_members_role_valid"]
    assert hm["ix"] == []  # ux_home_members_single_owner is gone at head (ADR 0007)

    ss = s["server_settings"]
    assert isinstance(ss, dict)
    assert ss["pk"]["constrained_columns"] == ["id"]
    assert [u["name"] for u in ss["uqs"]] == ["uq_server_settings_server_id"]
    assert [c["name"] for c in ss["cks"]] == ["ck_server_settings_single_row"]
    assert ss["cols"]["home_name"][1] is True
    assert set(ss["cols"]) == {
        "id",
        "server_id",
        "home_name",
        "created_at",
        "updated_at",
        "registration_open",
        "members_version",
    }
    assert ss["cols"]["registration_open"][1] is False
    assert ss["cols"]["members_version"] == ("INTEGER", False)

    ses = s["sessions"]
    assert isinstance(ses, dict)
    assert [u["name"] for u in ses["uqs"]] == ["uq_sessions_token_hash"]
    assert [i["name"] for i in ses["ix"]] == ["ix_sessions_user_id"]
    assert ses["cols"]["revoked_at"][1] is True
    assert ses["cols"]["user_agent"] == ("VARCHAR(255)", True)
    assert {f["options"]["ondelete"] for f in ses["fks"]} == {"CASCADE"}


async def test_fresh_database_has_one_settings_row(db_engine: AsyncEngine) -> None:
    async with db_engine.connect() as conn:
        rows = (
            await conn.execute(text("SELECT id, server_id, home_name FROM server_settings"))
        ).all()
    assert len(rows) == 1
    assert rows[0].id == 1
    assert rows[0].home_name is None
    assert uuid.UUID(rows[0].server_id)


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


def _hex() -> str:
    return uuid.uuid4().hex


async def test_roles_several_owners_check_and_single_row(db_engine: AsyncEngine) -> None:
    ids = [_hex() for _ in range(3)]
    async with db_engine.begin() as conn:
        for i, uid in enumerate(ids):
            await conn.execute(
                text("INSERT INTO users VALUES (:i,'A',:e,NULL,'h',1,:n,:n)"),
                {"i": uid, "e": f"a{i}@x.test", "n": NOW},
            )
        await conn.execute(
            text("INSERT INTO home_members VALUES (:u,'owner',:n)"), {"u": ids[0], "n": NOW}
        )
        # any number of members is allowed
        for uid in ids[1:]:
            await conn.execute(
                text("INSERT INTO home_members VALUES (:u,'member',:n)"), {"u": uid, "n": NOW}
            )
    async with db_engine.begin() as conn:
        # a second owner is allowed now (ADR 0007)
        await conn.execute(
            text("UPDATE home_members SET role='owner' WHERE user_id=:u"), {"u": ids[1]}
        )
        owners = (
            await conn.execute(text("SELECT count(*) FROM home_members WHERE role='owner'"))
        ).scalar_one()
    assert owners == 2
    async with db_engine.begin() as conn:
        with pytest.raises(IntegrityError):  # role CHECK
            await conn.execute(
                text("UPDATE home_members SET role='admin' WHERE user_id=:u"), {"u": ids[1]}
            )
    async with db_engine.begin() as conn:
        with pytest.raises(IntegrityError):  # FK enforced
            await conn.execute(
                text("INSERT INTO home_members VALUES (:u,'member',:n)"), {"u": "0" * 32, "n": NOW}
            )
    async with db_engine.begin() as conn:
        with pytest.raises(IntegrityError):  # single row
            await conn.execute(
                text(
                    "INSERT INTO server_settings (id, server_id, home_name, created_at, updated_at)"
                    " VALUES (2,:s,NULL,:n,:n)"
                ),
                {"s": _hex(), "n": NOW},
            )
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users"))
        count = (await conn.execute(text("SELECT count(*) FROM home_members"))).scalar_one()
    assert count == 0


# ---- data upgrade and downgrade -------------------------------------------------------------

TS_A = "2026-12-01 10:00:00.000000"
TS_B = "2026-12-05 10:00:00.000000"


@pytest.fixture
def db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    db = tmp_path / "m.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db}")
    get_settings.cache_clear()
    yield db
    get_settings.cache_clear()


def _rows(db: Path, sql: str) -> list[tuple[object, ...]]:
    con = sqlite3.connect(db)
    try:
        return con.execute(sql).fetchall()
    finally:
        con.close()


def _seed_0001(db: Path) -> dict[str, str]:
    ids = {k: _hex() for k in ("ua", "ub", "ha", "hb", "sa", "sb")}
    con = sqlite3.connect(db)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        for key, email, ts in (("ua", "a@x.test", TS_A), ("ub", "b@x.test", TS_B)):
            con.execute(
                "INSERT INTO users VALUES (?,?,?,NULL,'h',1,?,?)",
                (ids[key], key.upper(), email, ts, ts),
            )
        con.execute("INSERT INTO homes VALUES (?,?,?,?)", (ids["ha"], "Priya's Home", TS_A, TS_A))
        con.execute("INSERT INTO homes VALUES (?,?,?,?)", (ids["hb"], "Ravi's Home", TS_B, TS_B))
        con.execute("INSERT INTO home_members VALUES (?,?,'owner',?)", (ids["ha"], ids["ua"], TS_A))
        con.execute("INSERT INTO home_members VALUES (?,?,'owner',?)", (ids["hb"], ids["ub"], TS_B))
        for sid, uid, key in ((ids["sa"], ids["ua"], "a"), (ids["sb"], ids["ub"], "b")):
            con.execute(
                "INSERT INTO sessions VALUES (?,?,?,NULL,?,?,?,NULL)",
                (sid, uid, key * 64, TS_A, TS_A, "2027-01-01 00:00:00.000000"),
            )
        con.commit()
    finally:
        con.close()
    return ids


def test_data_upgrade_and_downgrade(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    ids = _seed_0001(db_path)

    command.upgrade(cfg, "head")
    assert _rows(db_path, "SELECT server_id, home_name FROM server_settings") == [
        (ids["ha"], "Priya's Home")
    ]
    assert _rows(db_path, "SELECT registration_open, members_version FROM server_settings") == [
        (1, 0)
    ]
    assert _rows(db_path, "SELECT user_id, role, created_at FROM home_members ORDER BY role") == [
        (ids["ub"], "member", TS_B),
        (ids["ua"], "owner", TS_A),
    ]
    assert {r[0] for r in _rows(db_path, "SELECT id FROM sessions")} == {ids["sa"], ids["sb"]}
    assert not _rows(db_path, "SELECT name FROM sqlite_master WHERE name='homes'")

    command.downgrade(cfg, "0001_initial_auth")
    assert _rows(db_path, "SELECT id, name FROM homes") == [(ids["ha"], "Priya's Home")]
    assert sorted(_rows(db_path, "SELECT home_id, user_id, role FROM home_members")) == sorted(
        [(ids["ha"], ids["ua"], "owner"), (ids["ha"], ids["ub"], "member")]
    )
    assert len(_rows(db_path, "SELECT id FROM sessions")) == 2
    assert _rows(db_path, "SELECT name FROM sqlite_master WHERE name='ix_home_members_user_id'")
    assert not _rows(db_path, "SELECT name FROM sqlite_master WHERE name='server_settings'")

    command.upgrade(cfg, "head")
    assert _rows(db_path, "SELECT server_id, home_name FROM server_settings") == [
        (ids["ha"], "Priya's Home")
    ]
    assert sorted(r[1] for r in _rows(db_path, "SELECT user_id, role FROM home_members")) == [
        "member",
        "owner",
    ]


def test_empty_database_upgrade_and_downgrade(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    command.upgrade(cfg, "head")
    rows = _rows(db_path, "SELECT server_id, home_name FROM server_settings")
    assert len(rows) == 1
    assert rows[0][1] is None
    assert uuid.UUID(str(rows[0][0]))
    command.downgrade(cfg, "0001_initial_auth")
    assert _rows(db_path, "SELECT count(*) FROM homes") == [(0,)]
    assert _rows(db_path, "SELECT count(*) FROM home_members") == [(0,)]


def test_upgrade_without_owner_makes_everyone_member(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    ids = _seed_0001(db_path)
    con = sqlite3.connect(db_path)
    try:
        con.execute("UPDATE home_members SET role='member'")
        con.commit()
    finally:
        con.close()
    command.upgrade(cfg, "head")
    assert _rows(db_path, "SELECT home_name FROM server_settings") == [(None,)]
    assert {r[0] for r in _rows(db_path, "SELECT role FROM home_members")} == {"member"}
    assert len(_rows(db_path, "SELECT user_id FROM home_members")) == 2
    assert ids  # seeded


def test_downgrade_to_base_and_reupgrade(db_path: Path) -> None:
    cfg = alembic_config()

    def tables() -> set[str]:
        return {r[0] for r in _rows(db_path, "SELECT name FROM sqlite_master WHERE type='table'")}

    command.upgrade(cfg, "head")
    assert {"users", "home_members", "server_settings", "sessions"} <= tables()
    assert "homes" not in tables()
    command.downgrade(cfg, "base")
    assert tables() <= {"alembic_version"}
    command.upgrade(cfg, "head")
    assert "server_settings" in tables()
