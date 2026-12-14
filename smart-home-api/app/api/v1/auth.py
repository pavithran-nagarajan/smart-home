from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, Response, status

from app.api.deps import DbDep, NowDep, SettingsDep, get_current_session
from app.core.errors import AppError
from app.core.rate_limit import AuthRateLimiter, client_ip, get_rate_limiter
from app.models import Session
from app.schemas.auth import AuthOut, LoginIn, RegisterIn
from app.schemas.registration import RegistrationStatusOut
from app.services import auth_service, server_service

LimiterDep = Annotated[AuthRateLimiter, Depends(get_rate_limiter)]


async def limit_auth_requests(request: Request, settings: SettingsDep, limiter: LimiterDep) -> None:
    """Per-IP limit across register, login and logout. Runs before auth and validation."""
    limiter.hit_ip(client_ip(request, settings), settings)


router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(limit_auth_requests)])

UserAgentHeader = Annotated[str | None, Header()]


@router.get("/registration", response_model=RegistrationStatusOut)
async def registration_status(
    db: DbDep, settings: SettingsDep, response: Response
) -> RegistrationStatusOut:
    """Public: is registration open right now? Returns one bit and nothing else (ADR 0008)."""
    response.headers["Cache-Control"] = "no-store"
    row = await server_service.get_server_settings(db)
    is_open, _locked = server_service.registration_state(settings, row)
    return RegistrationStatusOut(open=is_open)


@router.post("/register", response_model=AuthOut, status_code=status.HTTP_201_CREATED)
async def register(
    body: RegisterIn,
    db: DbDep,
    settings: SettingsDep,
    now: NowDep,
    user_agent: UserAgentHeader = None,
) -> AuthOut:
    result = await auth_service.register(db, body, settings, now, user_agent)
    return result.to_out()


@router.post("/login", response_model=AuthOut)
async def login(
    body: LoginIn,
    db: DbDep,
    settings: SettingsDep,
    now: NowDep,
    limiter: LimiterDep,
    user_agent: UserAgentHeader = None,
) -> AuthOut:
    limiter.check_login(body.email, settings)
    try:
        result = await auth_service.login(db, body, settings, now, user_agent)
    except AppError as exc:
        if exc.code == "invalid_credentials":
            limiter.record_login_failure(body.email)
        raise
    limiter.clear_login_failures(body.email)
    return result.to_out()


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    db: DbDep,
    now: NowDep,
    session: Annotated[Session, Depends(get_current_session)],
) -> Response:
    await auth_service.logout(db, session, now)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
