import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    DUMMY_HASH,
    hash_password,
    hash_token,
    new_session_token,
    verify_password,
)
from app.models import HomeMember, ServerSettings, Session, User
from app.schemas.auth import AuthOut, LoginIn, RegisterIn
from app.schemas.user import UserOut
from app.services import server_service

_MAX_HOME_NAME = 100
_MAX_USER_AGENT = 255


@dataclass(frozen=True)
class AuthResult:
    token: str
    session: Session
    user: User
    server: ServerSettings
    role: Literal["owner", "member"]

    def to_out(self) -> AuthOut:
        return AuthOut(
            access_token=self.token,
            expires_at=self.session.expires_at,
            user=UserOut.model_validate(self.user),
            home=server_service.build_home_out(self.server, self.role),
        )


def default_home_name(user_name: str) -> str:
    """ "<first word of name>'s Home", cut to 100 characters (ADR 0003)."""
    parts = user_name.split()
    first = parts[0] if parts else user_name
    return f"{first}'s Home"[:_MAX_HOME_NAME]


def new_session(
    user_id: uuid.UUID, settings: Settings, now: datetime, user_agent: str | None
) -> tuple[str, Session]:
    """Build (not persist) a session. Returns (plain token, Session with hashed token)."""
    token = new_session_token()
    session = Session(
        user_id=user_id,
        token_hash=hash_token(token),
        user_agent=user_agent[:_MAX_USER_AGENT] if user_agent else None,
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(days=settings.session_idle_days),
    )
    return token, session


async def register(
    db: AsyncSession,
    data: RegisterIn,
    settings: Settings,
    now: datetime,
    user_agent: str | None = None,
) -> AuthResult:
    """Create user, household membership and session in one transaction (ADR 0005)."""
    if not settings.registration_enabled:
        raise AppError(
            "registration_disabled", "Registration is turned off on this home server.", 403
        )

    password_hash = await asyncio.to_thread(hash_password, data.password)
    user = User(
        id=uuid.uuid4(),
        name=data.name,
        email=data.email,
        phone=data.phone,
        password_hash=password_hash,
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    token, session = new_session(user.id, settings, now, user_agent)
    try:
        db.add(user)
        await db.flush()  # a duplicate email fails here, before the membership exists
    except IntegrityError:
        await db.rollback()
        raise AppError("email_taken", "An account with this email already exists.", 409) from None

    role = await _add_membership(db, user.id, now)
    if role == "owner":
        await server_service.claim_home_name(db, default_home_name(data.name), now)
    db.add(session)
    await db.commit()
    server = await server_service.get_server_settings(db)
    return AuthResult(token=token, session=session, user=user, server=server, role=role)


async def _add_membership(
    db: AsyncSession, user_id: uuid.UUID, now: datetime
) -> Literal["owner", "member"]:
    """Owner if the server has no owner yet, otherwise member.

    The partial unique index allows one owner only. If a concurrent registration took the
    owner slot, the insert fails inside a savepoint and is retried once as member.
    """
    has_owner = (
        await db.execute(select(HomeMember.user_id).where(HomeMember.role == "owner").limit(1))
    ).first() is not None
    if not has_owner:
        try:
            async with db.begin_nested():
                db.add(HomeMember(user_id=user_id, role="owner", created_at=now))
            return "owner"
        except IntegrityError:
            pass
    db.add(HomeMember(user_id=user_id, role="member", created_at=now))
    return "member"


def not_authenticated() -> AppError:
    """The single 401 used for every rejected token, so the reason is never revealed."""
    return AppError(
        "not_authenticated",
        "Please sign in again.",
        401,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def resolve_session(
    db: AsyncSession, token: str, settings: Settings, now: datetime
) -> tuple[Session, User, Literal["owner", "member"]]:
    """Look up a session by token hash, validate it and apply the throttled sliding touch.

    The same query requires a home_members row; a user without one is rejected like a bad token.
    """
    row = (
        await db.execute(
            select(Session, User, HomeMember.role)
            .join(User, User.id == Session.user_id)
            .join(HomeMember, HomeMember.user_id == User.id)
            .where(Session.token_hash == hash_token(token))
        )
    ).one_or_none()
    if row is None:
        raise not_authenticated()
    session, user, role = row
    max_expiry = session.created_at + timedelta(days=settings.session_max_days)
    if (
        session.revoked_at is not None
        or session.expires_at <= now
        or max_expiry <= now
        or not user.is_active
    ):
        raise not_authenticated()

    if now - session.last_used_at >= timedelta(minutes=settings.session_touch_interval_minutes):
        session.last_used_at = now
        session.expires_at = min(now + timedelta(days=settings.session_idle_days), max_expiry)
        await db.commit()
    return session, user, server_service.to_role(role)


def invalid_credentials() -> AppError:
    return AppError(
        "invalid_credentials",
        "Email or password is incorrect",
        401,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def login(
    db: AsyncSession,
    data: LoginIn,
    settings: Settings,
    now: datetime,
    user_agent: str | None = None,
) -> AuthResult:
    """Verify credentials and open a new session.

    Unknown email, wrong password and inactive user all raise the same error. For an unknown
    email a verify against DUMMY_HASH still runs so response times match.
    """
    user = (await db.execute(select(User).where(User.email == data.email))).scalar_one_or_none()
    if user is None:
        await asyncio.to_thread(verify_password, data.password, DUMMY_HASH)
        raise invalid_credentials()

    valid, new_hash = await asyncio.to_thread(verify_password, data.password, user.password_hash)
    if not valid or not user.is_active:
        raise invalid_credentials()

    if new_hash is not None:
        user.password_hash = new_hash
        user.updated_at = now
    role = (
        await db.execute(select(HomeMember.role).where(HomeMember.user_id == user.id))
    ).scalar_one_or_none()
    if role is None:  # access removed: same answer as a wrong password
        raise invalid_credentials()
    server = await server_service.get_server_settings(db)
    token, session = new_session(user.id, settings, now, user_agent)
    db.add(session)
    await db.commit()
    return AuthResult(
        token=token, session=session, user=user, server=server, role=server_service.to_role(role)
    )


async def logout(db: AsyncSession, session: Session, now: datetime) -> None:
    session.revoked_at = now
    await db.commit()
