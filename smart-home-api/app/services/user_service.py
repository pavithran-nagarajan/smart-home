"""Editing the caller's own details (design 001-002 update, ADR 0013)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import User
from app.services.auth_service import not_authenticated


def email_taken() -> AppError:
    return AppError("email_taken", "An account with this email already exists.", 409)


async def update_me(
    db: AsyncSession, user_id: uuid.UUID, values: dict[str, Any], now: datetime
) -> None:
    """Write the changed columns of one user row in one transaction.

    0 rows (the account was deleted meanwhile) gives 401; a duplicate email gives 409.
    """
    if not values:
        return
    try:
        result = await db.execute(
            update(User).where(User.id == user_id).values(**values, updated_at=now)
        )
        if result.rowcount == 0:  # type: ignore[attr-defined]
            await db.rollback()
            raise not_authenticated()
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise email_taken() from None
