"""Migration 0003: several owners, registration switch, lock column (ADR 0007, 0008)."""

import re
import sqlite3
import uuid
from collections.abc import Iterator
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

TS1 = "2026-12-01 10:00:00.000000"
TS2 = "2026-12-02 10:00:00.000000"
TS3 = "2026-12-03 10:00:00.000000"


@pytest.fixture
def db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    db = tmp_path / "m3.db"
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


def _exec(db: Path, sql: str, args: tuple[object, ...] = ()) -> None:
    con = sqlite3.connect(db)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        con.execute(sql, args)
        con.commit()
    finally:
        con.close()


def _add_user(db: Path, role: str, ts: str, n: int) -> str:
    uid = uuid.uuid4().hex
    _exec(
        db,
        "INSERT INTO users VALUES (?,?,?,NULL,'h',1,?,?)",
        (uid, f"U{n}", f"u{n}@example.com", ts, ts),
    )
    _exec(db, "INSERT INTO home_members VALUES (?,?,?)", (uid, role, ts))
    return uid


def test_head_has_new_columns_and_no_index(db_path: Path) -> None:
    command.upgrade(alembic_config(), "head")
    assert _q(db_path, "SELECT registration_open, members_version FROM server_settings") == [(1, 0)]
    assert not _q(db_path, "SELECT name FROM sqlite_master WHERE name LIKE 'ux_home_members%'")
    ddl = str(_q(db_path, "SELECT sql FROM sqlite_master WHERE name='home_members'")[0][0])
    assert "ck_home_members_role_valid" in ddl


def test_two_owner_rows_are_accepted(db_path: Path) -> None:
    command.upgrade(alembic_config(), "head")
    _add_user(db_path, "owner", TS1, 1)
    _add_user(db_path, "owner", TS2, 2)
    assert _q(db_path, "SELECT count(*) FROM home_members WHERE role='owner'") == [(2,)]


def test_data_upgrade_from_0002_keeps_every_row(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0002_server_is_home")
    a = _add_user(db_path, "owner", TS1, 1)
    b = _add_user(db_path, "member", TS2, 2)
    before_users = _q(db_path, "SELECT * FROM users ORDER BY email")
    sid = _q(db_path, "SELECT server_id FROM server_settings")
    command.upgrade(cfg, "head")
    assert _q(db_path, "SELECT * FROM users ORDER BY email") == before_users
    assert dict(_q(db_path, "SELECT user_id, role FROM home_members")) == {  # type: ignore[arg-type]
        a: "owner",
        b: "member",
    }
    assert _q(db_path, "SELECT server_id FROM server_settings") == sid
    assert _q(db_path, "SELECT registration_open, members_version FROM server_settings") == [(1, 0)]


def test_downgrade_with_three_owners_keeps_earliest_and_warns(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    first = _add_user(db_path, "owner", TS1, 1)
    second = _add_user(db_path, "owner", TS2, 2)
    third = _add_user(db_path, "owner", TS3, 3)
    capsys.readouterr()
    command.downgrade(cfg, "0002_server_is_home")
    err = capsys.readouterr().err
    assert "WARNI" in err
    assert "2 owners were made members so that the older version's single-owner rule holds" in err
    assert str(uuid.UUID(second)) in err and str(uuid.UUID(third)) in err
    roles = dict(_q(db_path, "SELECT user_id, role FROM home_members"))  # type: ignore[arg-type]
    assert roles == {first: "owner", second: "member", third: "member"}
    assert "@" not in err.split("single-owner rule holds")[1]  # ids only, no emails


def test_downgrade_tie_on_created_at_is_broken_by_user_id(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    ids = sorted([_add_user(db_path, "owner", TS1, 1), _add_user(db_path, "owner", TS1, 2)])
    command.downgrade(cfg, "0002_server_is_home")
    roles = dict(_q(db_path, "SELECT user_id, role FROM home_members"))  # type: ignore[arg-type]
    assert roles[ids[0]] == "owner"
    assert roles[ids[1]] == "member"


def test_downgrade_with_registration_off_warns(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    _exec(db_path, "UPDATE server_settings SET registration_open = 0")
    capsys.readouterr()
    command.downgrade(cfg, "0002_server_is_home")
    err = capsys.readouterr().err
    assert (
        "Registration was turned off in the app. Set REGISTRATION_ENABLED=false before "
        "starting the older server, or registration will be open."
    ) in err


def test_downgrade_with_registration_on_does_not_warn(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    capsys.readouterr()
    command.downgrade(cfg, "0002_server_is_home")
    assert "Registration was turned off" not in capsys.readouterr().err


def test_downgrade_restores_exact_0002_shape_and_upgrade_again_works(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0002_server_is_home")
    engine = create_engine(f"sqlite:///{db_path}")
    try:
        with engine.connect() as conn:
            insp = inspect(conn)
            expected = {
                "cols": [
                    (c["name"], str(c["type"]), c["nullable"])
                    for c in insp.get_columns("server_settings")
                ],
                "cks": insp.get_check_constraints("server_settings"),
                "uqs": insp.get_unique_constraints("server_settings"),
                "pk": insp.get_pk_constraint("server_settings"),
                "ix": insp.get_indexes("home_members"),
            }
    finally:
        engine.dispose()
    command.upgrade(cfg, "head")
    sid = _q(db_path, "SELECT server_id, home_name FROM server_settings")
    _add_user(db_path, "owner", TS1, 1)
    command.downgrade(cfg, "0002_server_is_home")
    engine = create_engine(f"sqlite:///{db_path}")
    try:
        with engine.connect() as conn:
            insp = inspect(conn)
            actual = {
                "cols": [
                    (c["name"], str(c["type"]), c["nullable"])
                    for c in insp.get_columns("server_settings")
                ],
                "cks": insp.get_check_constraints("server_settings"),
                "uqs": insp.get_unique_constraints("server_settings"),
                "pk": insp.get_pk_constraint("server_settings"),
                "ix": insp.get_indexes("home_members"),
            }
    finally:
        engine.dispose()
    for state in (expected, actual):  # TextClause objects do not compare; compare their text
        for ix in state["ix"]:  # type: ignore[union-attr]
            ix["dialect_options"] = {k: str(v) for k, v in ix["dialect_options"].items()}
    assert actual == expected
    assert [c["name"] for c in actual["cks"]] == ["ck_server_settings_single_row"]  # type: ignore[union-attr]
    assert [i["name"] for i in actual["ix"]] == ["ux_home_members_single_owner"]  # type: ignore[union-attr]
    assert _q(db_path, "SELECT server_id, home_name FROM server_settings") == sid
    command.upgrade(cfg, "head")
    assert _q(db_path, "SELECT registration_open, members_version FROM server_settings") == [(1, 0)]
    assert _q(db_path, "PRAGMA foreign_key_check") == []


def test_head_downgrade_base_and_upgrade_on_fresh_file(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    assert _q(db_path, "SELECT version_num FROM alembic_version") == [
        ("0004_sessions_never_expire",)
    ]


def test_no_drift_after_upgrade_from_0002(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0002_server_is_home")
    command.upgrade(cfg, "head")
    engine = create_engine(f"sqlite:///{db_path}")
    try:
        with engine.connect() as conn:
            ctx = MigrationContext.configure(
                conn, opts={"compare_type": True, "render_as_batch": True}
            )
            assert list(compare_metadata(ctx, Base.metadata)) == []
    finally:
        engine.dispose()


def test_migration_source_is_portable() -> None:
    src = (ROOT / "alembic" / "versions" / "0003_multiple_owners.py").read_text(encoding="utf-8")
    for forbidden in ("PRAGMA", "sqlite_master", "batch_alter_table", "rowid"):
        assert forbidden.lower() not in src.lower(), forbidden
    assert not re.search(r"op\.execute\(\s*[\"']", src)
    assert "postgresql_where" in src and "sqlite_where" in src
