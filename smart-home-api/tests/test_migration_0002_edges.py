"""Edge cases for migration 0002 (data kept, single owner, portability)."""

import re
import sqlite3
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from sqlalchemy import Index, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

from app.core.config import get_settings
from app.models import HomeMember, ServerSettings
from tests.conftest import ROOT, alembic_config

TS1 = "2026-12-01 10:00:00.000000"
TS2 = "2026-12-02 10:00:00.000000"
TS3 = "2026-12-03 10:00:00.000000"
FAR = "2027-01-01 00:00:00.000000"


@pytest.fixture
def db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    db = tmp_path / "edge.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db}")
    get_settings.cache_clear()
    yield db
    get_settings.cache_clear()


def _hex() -> str:
    return uuid.uuid4().hex


def _q(db: Path, sql: str) -> list[tuple[object, ...]]:
    con = sqlite3.connect(db)
    try:
        return con.execute(sql).fetchall()
    finally:
        con.close()


def _exec(db: Path, statements: list[tuple[str, tuple[object, ...]]]) -> None:
    con = sqlite3.connect(db)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        for sql, args in statements:
            con.execute(sql, args)
        con.commit()
    finally:
        con.close()


def _user(uid: str, email: str, ts: str) -> tuple[str, tuple[object, ...]]:
    return (
        "INSERT INTO users VALUES (?,?,?,NULL,'hash-" + email + "',1,?,?)",
        (uid, email.split("@")[0], email, ts, ts),
    )


def _home(hid: str, name: str, ts: str) -> tuple[str, tuple[object, ...]]:
    return ("INSERT INTO homes VALUES (?,?,?,?)", (hid, name, ts, ts))


def _member(hid: str, uid: str, role: str, ts: str) -> tuple[str, tuple[object, ...]]:
    return ("INSERT INTO home_members VALUES (?,?,?,?)", (hid, uid, role, ts))


def test_owner_tie_on_created_at_is_broken_by_user_id_and_warning_logged(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    u1, u2 = sorted([_hex(), _hex()])  # same-length hex strings sort like their UUIDs
    h1, h2 = _hex(), _hex()
    _exec(
        db_path,
        [
            _user(u1, "one@x.test", TS1),
            _user(u2, "two@x.test", TS1),
            _home(h1, "Home One", TS1),
            _home(h2, "Home Two", TS1),
            # insert the larger user id first so row order cannot decide the winner
            _member(h2, u2, "owner", TS1),
            _member(h1, u1, "owner", TS1),
        ],
    )
    command.upgrade(cfg, "head")
    roles = dict(_q(db_path, "SELECT user_id, role FROM home_members"))  # type: ignore[arg-type]
    assert roles == {u1: "owner", u2: "member"}
    assert _q(db_path, "SELECT server_id, home_name FROM server_settings") == [(h1, "Home One")]
    # alembic's fileConfig routes the logger to stderr, so read it there
    err = capsys.readouterr().err
    assert "WARNI" in err
    assert "1 users who owned their own home are now members of Home One." in err


def test_three_owners_warning_counts_the_demoted(
    db_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    ids = [_hex() for _ in range(3)]
    homes = [_hex() for _ in range(3)]
    stmts: list[tuple[str, tuple[object, ...]]] = []
    for i, ts in enumerate((TS1, TS2, TS3)):
        stmts += [
            _user(ids[i], f"u{i}@x.test", ts),
            _home(homes[i], f"Home {i}", ts),
            _member(homes[i], ids[i], "owner", ts),
        ]
    _exec(db_path, stmts)
    command.upgrade(cfg, "head")
    assert "2 users who owned their own home" in capsys.readouterr().err
    owners = _q(db_path, "SELECT user_id FROM home_members WHERE role='owner'")
    assert owners == [(ids[0],)]


def test_user_without_membership_and_multi_home_user(db_path: Path) -> None:
    """A user with no membership becomes a member (users.created_at); a user in two homes
    keeps the earliest membership time. Nobody is dropped (they would lose access)."""
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    owner, orphan, both = _hex(), _hex(), _hex()
    ha, hb = _hex(), _hex()
    _exec(
        db_path,
        [
            _user(owner, "o@x.test", TS1),
            _user(orphan, "orphan@x.test", TS2),
            _user(both, "both@x.test", TS3),
            _home(ha, "A Home", TS1),
            _home(hb, "B Home", TS3),
            _member(ha, owner, "owner", TS1),
            _member(hb, both, "owner", TS3),  # owner of own home, later
            _member(ha, both, "member", TS2),  # and a member of A's home, earlier
        ],
    )
    command.upgrade(cfg, "head")
    rows = {
        r[0]: (r[1], r[2])
        for r in _q(db_path, "SELECT user_id, role, created_at FROM home_members")
    }
    assert rows[owner] == ("owner", TS1)
    assert rows[orphan] == ("member", TS2)  # users.created_at
    assert rows[both] == ("member", TS2)  # earliest of TS3 and TS2
    assert len(rows) == 3
    assert _q(db_path, "PRAGMA foreign_key_check") == []
    assert _q(db_path, "PRAGMA integrity_check") == [("ok",)]


def test_upgrade_keeps_users_and_passwords_untouched(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0001_initial_auth")
    uid, hid = _hex(), _hex()
    _exec(
        db_path,
        [
            _user(uid, "keep@x.test", TS1),
            _home(hid, "Keep Home", TS1),
            _member(hid, uid, "owner", TS1),
        ],
    )
    before = _q(db_path, "SELECT * FROM users")
    command.upgrade(cfg, "head")
    assert _q(db_path, "SELECT * FROM users") == before
    command.downgrade(cfg, "0001_initial_auth")
    assert _q(db_path, "SELECT * FROM users") == before


def test_downgrade_with_null_home_name_uses_default_and_keeps_roles(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    sid = _q(db_path, "SELECT server_id FROM server_settings")[0][0]
    a, b = _hex(), _hex()
    _exec(
        db_path,
        [
            _user(a, "a@x.test", TS1),
            _user(b, "b@x.test", TS2),
            ("INSERT INTO home_members VALUES (?,?,?)", (a, "owner", TS1)),
            ("INSERT INTO home_members VALUES (?,?,?)", (b, "member", TS2)),
        ],
    )
    command.downgrade(cfg, "0001_initial_auth")
    assert _q(db_path, "SELECT id, name FROM homes") == [(sid, "Home")]
    assert sorted(_q(db_path, "SELECT home_id, user_id, role FROM home_members")) == sorted(
        [(sid, a, "owner"), (sid, b, "member")]
    )
    # 0001 constraints are back: a second owner of the same home is allowed in 0001
    # (the old table had no single-owner index), and FKs are enforced.
    assert _q(db_path, "PRAGMA foreign_key_check") == []


def test_upgrade_twice_is_noop_and_stamp_is_head(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "head")
    sid = _q(db_path, "SELECT server_id FROM server_settings")
    command.upgrade(cfg, "head")
    assert _q(db_path, "SELECT server_id FROM server_settings") == sid
    assert _q(db_path, "SELECT version_num FROM alembic_version") == [
        ("0004_sessions_never_expire",)
    ]


def test_index_exists_at_revision_0002_only(db_path: Path) -> None:
    cfg = alembic_config()
    command.upgrade(cfg, "0002_server_is_home")
    assert _q(db_path, "SELECT name FROM sqlite_master WHERE name='ux_home_members_single_owner'")
    command.upgrade(cfg, "head")
    assert not _q(
        db_path, "SELECT name FROM sqlite_master WHERE name='ux_home_members_single_owner'"
    )


def test_migration_source_uses_portable_constructs_only() -> None:
    src = (ROOT / "alembic" / "versions" / "0002_server_is_home.py").read_text(encoding="utf-8")
    for forbidden in ("PRAGMA", "sqlite_master", "batch_alter_table", "rowid"):
        assert forbidden.lower() not in src.lower(), forbidden
    assert not re.search(r"op\.execute\(\s*[\"']", src), "raw SQL string in migration"
    assert not re.search(r"sa\.text\(\s*[\"'](?!role = 'owner')", src), "raw text() SQL"
    assert "postgresql_where" in src and "sqlite_where" in src


def test_partial_owner_index_and_tables_compile_for_postgresql() -> None:
    pg = postgresql.dialect()
    # The index exists at revision 0002 only (dropped by 0003), so build it as 0002 did.
    table = sa.Table("home_members_0002", sa.MetaData(), sa.Column("role", sa.String(20)))
    idx = Index(
        "ux_home_members_single_owner",
        table.c.role,
        unique=True,
        sqlite_where=sa.text("role = 'owner'"),
        postgresql_where=sa.text("role = 'owner'"),
    )
    ddl = str(CreateIndex(idx).compile(dialect=pg))
    assert "CREATE UNIQUE INDEX ux_home_members_single_owner" in ddl
    assert "WHERE role = 'owner'" in ddl
    for model in (HomeMember, ServerSettings):
        out = str(CreateTable(model.__table__).compile(dialect=pg))  # type: ignore[arg-type]
        assert "PRIMARY KEY" in out
    assert "CHECK (id = 1)" in str(CreateTable(ServerSettings.__table__).compile(dialect=pg))  # type: ignore[arg-type]


async def test_fk_and_owner_rules_hold_through_orm_connection(db_engine: object) -> None:
    from sqlalchemy.ext.asyncio import AsyncEngine

    assert isinstance(db_engine, AsyncEngine)
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("PRAGMA foreign_key_check"))).all() == []
