"""one server is one home: drop homes, key home_members by user, add server_settings

Revision ID: 0002_server_is_home
Revises: 0001_initial_auth
Create Date: 2026-12-13

The table rebuild reads the rows into Python, drops, creates and bulk-inserts. That keeps it
portable (no SQLite-only statements, no renamed tables keeping old constraint names).
"""

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from alembic import op

from app.db.base import UTCDateTime

revision: str = "0002_server_is_home"
down_revision: str | None = "0001_initial_auth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

log = logging.getLogger("alembic.runtime.migration")

# Lightweight table definitions used only for reading and bulk inserts.
users_t = sa.table(
    "users",
    sa.column("id", sa.Uuid()),
    sa.column("created_at", UTCDateTime()),
)
homes_t = sa.table(
    "homes",
    sa.column("id", sa.Uuid()),
    sa.column("name", sa.String()),
    sa.column("created_at", UTCDateTime()),
    sa.column("updated_at", UTCDateTime()),
)
old_members_t = sa.table(
    "home_members",
    sa.column("home_id", sa.Uuid()),
    sa.column("user_id", sa.Uuid()),
    sa.column("role", sa.String()),
    sa.column("created_at", UTCDateTime()),
)
new_members_t = sa.table(
    "home_members",
    sa.column("user_id", sa.Uuid()),
    sa.column("role", sa.String()),
    sa.column("created_at", UTCDateTime()),
)
settings_t = sa.table(
    "server_settings",
    sa.column("id", sa.Integer()),
    sa.column("server_id", sa.Uuid()),
    sa.column("home_name", sa.String()),
    sa.column("created_at", UTCDateTime()),
    sa.column("updated_at", UTCDateTime()),
)


def _create_new_home_members() -> None:
    op.create_table(
        "home_members",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.CheckConstraint("role IN ('owner','member')", name=op.f("ck_home_members_role_valid")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_home_members_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_home_members")),
    )
    op.create_index(
        "ux_home_members_single_owner",
        "home_members",
        ["role"],
        unique=True,
        sqlite_where=sa.text("role = 'owner'"),
        postgresql_where=sa.text("role = 'owner'"),
    )


def upgrade() -> None:
    bind = op.get_bind()
    now = datetime.now(UTC)

    members = bind.execute(
        sa.select(
            old_members_t.c.user_id,
            old_members_t.c.role,
            old_members_t.c.created_at,
            old_members_t.c.home_id,
            homes_t.c.name,
        ).select_from(old_members_t.join(homes_t, homes_t.c.id == old_members_t.c.home_id))
    ).all()
    users = bind.execute(sa.select(users_t.c.id, users_t.c.created_at)).all()

    owners = sorted(
        (m for m in members if m.role == "owner"), key=lambda m: (m.created_at, str(m.user_id))
    )
    owner = owners[0] if owners else None
    if len(owners) > 1:
        log.warning(
            "%d users who owned their own home are now members of %s.",
            len(owners) - 1,
            owner.name if owner else "",
        )

    op.create_table(
        "server_settings",
        sa.Column("id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("server_id", sa.Uuid(), nullable=False),
        sa.Column("home_name", sa.String(length=100), nullable=True),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.CheckConstraint("id = 1", name=op.f("ck_server_settings_single_row")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_server_settings")),
        sa.UniqueConstraint("server_id", name=op.f("uq_server_settings_server_id")),
    )
    op.bulk_insert(
        settings_t,
        [
            {
                "id": 1,
                "server_id": owner.home_id if owner else uuid.uuid4(),
                "home_name": owner.name if owner else None,
                "created_at": now,
                "updated_at": now,
            }
        ],
    )

    op.drop_index(op.f("ix_home_members_user_id"), table_name="home_members")
    op.drop_table("home_members")
    op.drop_table("homes")
    _create_new_home_members()

    earliest: dict[uuid.UUID, datetime] = {}
    for m in members:
        if m.user_id not in earliest or m.created_at < earliest[m.user_id]:
            earliest[m.user_id] = m.created_at
    rows: list[dict[str, Any]] = []
    for u in users:
        if owner is not None and u.id == owner.user_id:
            rows.append({"user_id": u.id, "role": "owner", "created_at": owner.created_at})
        else:
            rows.append(
                {"user_id": u.id, "role": "member", "created_at": earliest.get(u.id, u.created_at)}
            )
    if rows:
        op.bulk_insert(new_members_t, rows)


def downgrade() -> None:
    bind = op.get_bind()
    settings = bind.execute(
        sa.select(
            settings_t.c.server_id,
            settings_t.c.home_name,
            settings_t.c.created_at,
            settings_t.c.updated_at,
        ).where(settings_t.c.id == 1)
    ).first()
    members = bind.execute(
        sa.select(new_members_t.c.user_id, new_members_t.c.role, new_members_t.c.created_at)
    ).all()

    op.drop_index("ux_home_members_single_owner", table_name="home_members")
    op.drop_table("home_members")
    op.drop_table("server_settings")

    op.create_table(
        "homes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_homes")),
    )
    op.create_table(
        "home_members",
        sa.Column("home_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.CheckConstraint("role IN ('owner','member')", name=op.f("ck_home_members_role_valid")),
        sa.ForeignKeyConstraint(
            ["home_id"],
            ["homes.id"],
            name=op.f("fk_home_members_home_id_homes"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_home_members_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("home_id", "user_id", name=op.f("pk_home_members")),
    )
    op.create_index(op.f("ix_home_members_user_id"), "home_members", ["user_id"], unique=False)

    if members and settings is not None:
        op.bulk_insert(
            homes_t,
            [
                {
                    "id": settings.server_id,
                    "name": settings.home_name or "Home",
                    "created_at": settings.created_at,
                    "updated_at": settings.updated_at,
                }
            ],
        )
        op.bulk_insert(
            old_members_t,
            [
                {
                    "home_id": settings.server_id,
                    "user_id": m.user_id,
                    "role": m.role,
                    "created_at": m.created_at,
                }
                for m in members
            ],
        )
