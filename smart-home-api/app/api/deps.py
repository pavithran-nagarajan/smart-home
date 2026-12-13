import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.session import get_db
from app.models import Home, HomeMember, Session, User
from app.services import auth_service

_bearer = HTTPBearer(auto_error=False)

DbDep = Annotated[AsyncSession, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_now() -> datetime:
    return clock.now()


NowDep = Annotated[datetime, Depends(get_now)]


@dataclass(frozen=True)
class AuthContext:
    session: Session
    user: User


async def get_auth_context(
    db: DbDep,
    settings: SettingsDep,
    now: NowDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> AuthContext:
    """Validate the bearer token (design section 5, steps 1 to 5)."""
    if credentials is None or not credentials.credentials.strip():
        raise auth_service.not_authenticated()
    session, user = await auth_service.resolve_session(
        db, credentials.credentials.strip(), settings, now
    )
    return AuthContext(session=session, user=user)


AuthDep = Annotated[AuthContext, Depends(get_auth_context)]


async def get_current_session(auth: AuthDep) -> Session:
    return auth.session


async def get_current_user(auth: AuthDep) -> User:
    return auth.user


@dataclass(frozen=True)
class HomeAccess:
    home: Home
    role: Literal["owner", "member"]


async def get_home_membership(
    home_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    db: DbDep,
) -> HomeAccess:
    """Every home-scoped route depends on this. Non-members get 404, never 403 (ADR 0003)."""
    row = (
        await db.execute(
            select(Home, HomeMember.role)
            .join(HomeMember, HomeMember.home_id == Home.id)
            .where(Home.id == home_id, HomeMember.user_id == user.id)
        )
    ).one_or_none()
    if row is None:
        raise AppError("not_found", "Not found.", 404)
    home, role = row
    return HomeAccess(home=home, role="owner" if role == "owner" else "member")


HomeAccessDep = Annotated[HomeAccess, Depends(get_home_membership)]
