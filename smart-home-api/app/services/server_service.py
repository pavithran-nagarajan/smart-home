"""This server's identity and home name (the one-row server_settings table, ADR 0005)."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.models import HomeMember, ServerSettings
from app.schemas.home import HomeOut


class ServerSettingsMissingError(RuntimeError):
    pass


async def get_server_settings(db: AsyncSession) -> ServerSettings:
    stmt = select(ServerSettings).where(ServerSettings.id == 1)
    row = (await db.execute(stmt.execution_options(populate_existing=True))).scalar_one_or_none()
    if row is None:
        raise ServerSettingsMissingError(
            "Server settings are missing. Run `alembic upgrade head` on a backed-up database."
        )
    return row


async def claim_home_name(db: AsyncSession, name: str, now: datetime) -> None:
    """Set the home name only while it is still null (the first owner names the home)."""
    await db.execute(
        update(ServerSettings)
        .where(ServerSettings.id == 1, ServerSettings.home_name.is_(None))
        .values(home_name=name, updated_at=now)
    )


def registration_state(settings: Settings, row: ServerSettings) -> tuple[bool, bool]:
    """Return (open, locked) for registration (ADR 0008).

    Locked means REGISTRATION_ENABLED=false; then registration is closed whatever the switch says.
    """
    locked = not settings.registration_enabled
    return (not locked and row.registration_open, locked)


REGISTRATION_LOCKED_MESSAGE = (
    "Registration is locked off by the server setting REGISTRATION_ENABLED=false. "
    "Change it on the server to use this switch."
)


async def set_registration_open(
    db: AsyncSession, settings: Settings, value: bool, now: datetime
) -> tuple[bool, bool]:
    """Store the switch and return (open, locked). Raises 409 when the environment locks it."""
    if not settings.registration_enabled:
        raise AppError("registration_locked", REGISTRATION_LOCKED_MESSAGE, 409)
    await db.execute(
        update(ServerSettings)
        .where(ServerSettings.id == 1)
        .values(registration_open=value, updated_at=now)
    )
    await db.commit()
    return registration_state(settings, await get_server_settings(db))


def to_role(value: str) -> Literal["owner", "member"]:
    return "owner" if value == "owner" else "member"


def build_home_out(settings_row: ServerSettings, role: Literal["owner", "member"]) -> HomeOut:
    return HomeOut(server_id=settings_row.server_id, name=settings_row.home_name, role=role)


async def load_server_settings(engine: AsyncEngine) -> ServerSettings:
    """Read the settings row once at start-up. Raises ServerSettingsMissingError if absent."""
    async with AsyncSession(engine, expire_on_commit=False) as db:
        return await get_server_settings(db)


async def rename_home(db: AsyncSession, caller_id: uuid.UUID, name: str, now: datetime) -> HomeOut:
    """Set the home name under the household lock; the caller must still be an owner."""
    from app.services import member_service  # local: member_service imports this module

    await member_service.lock_household(db)
    role = (
        await db.execute(select(HomeMember.role).where(HomeMember.user_id == caller_id))
    ).scalar_one_or_none()
    if role is None:
        await db.rollback()
        raise AppError(
            "not_authenticated",
            "Please sign in again.",
            401,
            headers={"WWW-Authenticate": "Bearer"},
        )
    if role != "owner":
        await db.rollback()
        raise member_service.forbidden()
    await db.execute(
        update(ServerSettings).where(ServerSettings.id == 1).values(home_name=name, updated_at=now)
    )
    await db.commit()
    return build_home_out(await get_server_settings(db), "owner")
