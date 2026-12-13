from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import Session, User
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
    role: Literal["owner", "member"]


async def get_auth_context(
    db: DbDep,
    settings: SettingsDep,
    now: NowDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> AuthContext:
    """Validate the bearer token (design section 5: session, user and home_members role)."""
    if credentials is None or not credentials.credentials.strip():
        raise auth_service.not_authenticated()
    session, user, role = await auth_service.resolve_session(
        db, credentials.credentials.strip(), settings, now
    )
    return AuthContext(session=session, user=user, role=role)


AuthDep = Annotated[AuthContext, Depends(get_auth_context)]


async def get_current_session(auth: AuthDep) -> Session:
    return auth.session


async def get_current_user(auth: AuthDep) -> User:
    return auth.user
