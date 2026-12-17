"""Migration 0004: sessions.expires_at becomes nullable; valid sessions stop expiring (ADR 0014)."""

import sqlite3
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect

import app.models  # noqa: F401
from app.core.config import get_settings
from app.db.base import Base
from tests.conftest import ROOT, alembic_config

TS = "2026-12-01 10:00:00.000000"


def _ts(delta: timedelta) -> str:
    return (datetime.now(UTC) + delta).strftime("%Y-%m-%d %H:%M:%S.%f")


@pytest.fixture
def db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    db = tmp_path / "m4.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db}")
    get_settings.cache_clear()
    yield db
    get_settings.cache_clear()


def _q(db: Path, sql: str) -> list[tuple[object, ...]]:
    con = sqlite3.connect(db)
    try:
        return con.execute(sql).fetchall()
    finally:
        con.close()


def _seed_user_and_sessions(db: Path) -> dict[str, str]:
    """A valid, an already-expired and a revoked session, as 0003 would hold them."""
    uid = uuid.uuid4().hex
    ids = {k: uuid.uuid4().hex for k in ("valid", "expired", "revoked")}
    con = sqlite3.connect(db)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        con.execute(
            "INSERT INTO users VALUES (?,?,?,NULL,'h',1,?,?)", (uid, "A", "a@x.test", TS, TS)
        )
        con.execute("INSERT INTO home_members VALUES (?,'owner',?)", (uid, TS))
        rows = [
            ("valid", _ts(timedelta(days=10)), None),
            ("expired", _ts(timedelta(days=-10)), None),
            ("revoked", _ts(timedelta(days=10)), TS),
        ]
        for key, expires, revoked in rows:
            con.execute(
                "INSERT INTO sessions VALUES (?,?,?,NULL,?,?,?,?)",
                (ids[key], uid, key * 20, TS, TS, expires, revoked),
            )
        con.commit()
    finally:
        con.close()
    ids["user"] = uid
    return ids


def test_head_has_nullable_expires_at_and_the_same_constraints(db_path: Path) -> None:
    command.upgrade(alembic_config(), "head")
    engine = create_engine(f"sqlite:///{db_path}")
    try:
        insp = inspect(engine)
        cols = {c["name"]: c["nullable"] for c in insp.get_columns("sessions")}
        assert cols["expires_at"] is True
        assert cols["last_used_at"] is False
        assert cols["revoked_at"] is True
        assert [u["name"] for u in insp.get_unique_constraints("sessions")] == [
            "uq_sessions_token_hash"
        ]
        assert [i["name"] for i in insp.get_indexes("sessions")] == ["ix_sessions_user_id"]
        assert insp.get_pk_constraint("sessions")["name"] == "pk_sessions"
        fks = insp.get_foreign_keys("sessions")
        assert [(f["name"], f["options"]["ondelete"]) for f in fks] == [
            ("fk_sessions_user_id_users", "CASCADE")
        ]
        with engine.connect() as conn:
            ctx = MigrationContext.configure(
                conn, opts={"compare_type": True, "render_as_batch": True}
            )
            assert list(compare_metadata(ctx, Base.metadata)) == []
    finally:
        engine.dispose()


def test_only_the_valid_session_becomes_null(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0003_multiple_owners")
    ids = _seed_user_and_sessions(db_path)
    capsys.readouterr()
    command.upgrade(cfg, "head")
    err = capsys.readouterr().err
    rows = dict(_q(db_path, "SELECT id, expires_at FROM sessions"))
    assert rows[ids["valid"]] is None
    assert rows[ids["expired"]] is not None
    assert rows[ids["revoked"]] is not None
    assert "1 sessions no longer expire; 1 already-expired sessions stay ended." in err


def test_downgrade_fills_nulls_restores_not_null_and_upgrade_works_again(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0003_multiple_owners")
    ids = _seed_user_and_sessions(db_path)
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0003_multiple_owners")

    engine = create_engine(f"sqlite:///{db_path}")
    try:
        cols = {c["name"]: c["nullable"] for c in inspect(engine).get_columns("sessions")}
        assert cols["expires_at"] is False
    finally:
        engine.dispose()
    filled = _q(db_path, f"SELECT expires_at FROM sessions WHERE id='{ids['valid']}'")[0][0]
    assert isinstance(filled, str)
    when = datetime.fromisoformat(filled).replace(tzinfo=UTC)
    assert abs(when - (datetime.now(UTC) + timedelta(days=30))) < timedelta(minutes=5)
    assert len(_q(db_path, "SELECT id FROM sessions")) == 3

    command.upgrade(cfg, "head")
    assert _q(db_path, f"SELECT expires_at FROM sessions WHERE id='{ids['valid']}'")[0][0] is None
    assert _q(db_path, "SELECT version_num FROM alembic_version") == [
        ("0004_sessions_never_expire",)
    ]


def test_deleting_a_user_still_cascades_to_sessions(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0003_multiple_owners")
    ids = _seed_user_and_sessions(db_path)
    command.upgrade(cfg, "head")
    con = sqlite3.connect(db_path)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("DELETE FROM users WHERE id=?", (ids["user"],))
        con.commit()
    finally:
        con.close()
    assert _q(db_path, "SELECT count(*) FROM sessions") == [(0,)]


def test_migration_source_is_portable() -> None:
    src = (ROOT / "alembic" / "versions" / "0004_sessions_never_expire.py").read_text(
        encoding="utf-8"
    )
    for forbidden in ("PRAGMA", "sqlite_master", "rowid", "op.execute("):
        assert forbidden not in src, forbidden
