"""several owners per home, registration switch, household lock column

Revision ID: 0003_multiple_owners
Revises: 0002_server_is_home
Create Date: 2026-12-14

Upgrade drops the single-owner index and adds two columns to server_settings (ADR 0007, 0008).
The downgrade rebuilds server_settings with 0002's portable pattern (read, drop, create,
bulk insert) because Alembic's SQLite batch mode does not reflect CHECK constraints.
"""

import logging
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.base import UTCDateTime

revision: str = "0003_multiple_owners"
down_revision: str | None = "0002_server_is_home"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

log = logging.getLogger("alembic.runtime.migration")

members_t = sa.table(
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
    sa.column("registration_open", sa.Boolean()),
    sa.column("members_version", sa.Integer()),
)


def upgrade() -> None:
    op.drop_index("ux_home_members_single_owner", table_name="home_members")
    op.add_column(
        "server_settings",
        sa.Column("registration_open", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(
        "server_settings",
        sa.Column("members_version", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    bind = op.get_bind()
    owners = bind.execute(
        sa.select(members_t.c.user_id, members_t.c.created_at).where(members_t.c.role == "owner")
    ).all()
    settings = bind.execute(
        sa.select(
            settings_t.c.id,
            settings_t.c.server_id,
            settings_t.c.home_name,
            settings_t.c.created_at,
            settings_t.c.updated_at,
            settings_t.c.registration_open,
        )
    ).all()

    if len(owners) > 1:
        ordered = sorted(owners, key=lambda o: (o.created_at, str(o.user_id)))
        demoted = [o.user_id for o in ordered[1:]]
        bind.execute(
            sa.update(members_t).where(members_t.c.user_id.in_(demoted)).values(role="member")
        )
        log.warning(
            "%d owners were made members so that the older version's single-owner rule holds: %s.",
            len(demoted),
            ", ".join(str(u) for u in demoted),
        )
    if any(not row.registration_open for row in settings):
        log.warning(
            "Registration was turned off in the app. Set REGISTRATION_ENABLED=false before "
            "starting the older server, or registration will be open."
        )

    op.drop_table("server_settings")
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
    if settings:
        op.bulk_insert(
            settings_t,
            [
                {
                    "id": row.id,
                    "server_id": row.server_id,
                    "home_name": row.home_name,
                    "created_at": row.created_at,
                    "updated_at": row.updated_at,
                }
                for row in settings
            ],
        )
    op.create_index(
        "ux_home_members_single_owner",
        "home_members",
        ["role"],
        unique=True,
        sqlite_where=sa.text("role = 'owner'"),
        postgresql_where=sa.text("role = 'owner'"),
    )
