"""This server's identity and home name (the one-row server_settings table, ADR 0005)."""

from datetime import datetime
from typing import Literal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import ServerSettings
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


def to_role(value: str) -> Literal["owner", "member"]:
    return "owner" if value == "owner" else "member"


def build_home_out(settings_row: ServerSettings, role: Literal["owner", "member"]) -> HomeOut:
    return HomeOut(server_id=settings_row.server_id, name=settings_row.home_name, role=role)


async def load_server_settings(engine: AsyncEngine) -> ServerSettings:
    """Read the settings row once at start-up. Raises ServerSettingsMissingError if absent."""
    async with AsyncSession(engine, expire_on_commit=False) as db:
        return await get_server_settings(db)
