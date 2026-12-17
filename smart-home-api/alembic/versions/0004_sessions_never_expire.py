"""sessions never expire: sessions.expires_at becomes nullable (ADR 0014)

Revision ID: 0004_sessions_never_expire
Revises: 0003_multiple_owners
Create Date: 2026-12-17

Upgrade makes sessions.expires_at nullable and sets it to NULL (never expires) on every
session that is neither revoked nor already expired. Sessions that had expired keep their
past date and stay ended. Downgrade gives every NULL a date 30 days ahead and restores
NOT NULL. The table is rebuilt from an explicit copy of what 0001 created, so SQLite does
not depend on reflection.
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from alembic import op

from app.db.base import UTCDateTime

revision: str = "0004_sessions_never_expire"
down_revision: str | None = "0003_multiple_owners"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

log = logging.getLogger("alembic.runtime.migration")

_OLD_IDLE_DAYS = 30

sessions_t = sa.table(
    "sessions",
    sa.column("expires_at", UTCDateTime()),
    sa.column("revoked_at", UTCDateTime()),
    sa.column("created_at", UTCDateTime()),
)


def _sessions_copy(nullable: bool) -> sa.Table:
    """The sessions table exactly as 0001 created it, with expires_at nullable or not."""
    meta = sa.MetaData()
    table = sa.Table(
        "sessions",
        meta,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("user_agent", sa.String(length=255), nullable=True),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("last_used_at", UTCDateTime(), nullable=False),
        sa.Column("expires_at", UTCDateTime(), nullable=nullable),
        sa.Column("revoked_at", UTCDateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_sessions_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sessions")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_sessions_token_hash")),
    )
    sa.Index(op.f("ix_sessions_user_id"), table.c.user_id)
    # The referenced table only has to exist in the metadata for the foreign key.
    sa.Table("users", meta, sa.Column("id", sa.Uuid(), primary_key=True))
    return table


def upgrade() -> None:
    with op.batch_alter_table(
        "sessions", copy_from=_sessions_copy(nullable=False), recreate="auto"
    ) as batch:
        batch.alter_column("expires_at", existing_type=UTCDateTime(), nullable=True)

    bind = op.get_bind()
    now = datetime.now(UTC)
    result = bind.execute(
        sa.update(sessions_t)
        .where(sessions_t.c.revoked_at.is_(None), sessions_t.c.expires_at > now)
        .values(expires_at=None)
    )
    ended = bind.execute(
        sa.select(sa.func.count())
        .select_from(sessions_t)
        .where(sessions_t.c.revoked_at.is_(None), sessions_t.c.expires_at.is_not(None))
    ).scalar_one()
    log.info(
        "%d sessions no longer expire; %d already-expired sessions stay ended.",
        result.rowcount,
        ended,
    )


def downgrade() -> None:
    bind = op.get_bind()
    now = datetime.now(UTC)
    bind.execute(
        sa.update(sessions_t)
        .where(sessions_t.c.expires_at.is_(None))
        .values(expires_at=now + timedelta(days=_OLD_IDLE_DAYS))
    )
    with op.batch_alter_table(
        "sessions", copy_from=_sessions_copy(nullable=True), recreate="auto"
    ) as batch:
        batch.alter_column("expires_at", existing_type=UTCDateTime(), nullable=False)
    log.info(
        "Sessions now expire again after %d idle days; sessions older than 180 days end at "
        "the next request.",
        _OLD_IDLE_DAYS,
    )
