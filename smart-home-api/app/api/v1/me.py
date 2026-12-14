import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import ActionLimitDep, AuthDep, DbDep, SettingsDep
from app.core.rate_limit import AuthRateLimiter, get_rate_limiter
from app.core.security import verify_password
from app.schemas.member import DeleteAccountIn
from app.schemas.user import MeOut, UserOut
from app.services import member_service, server_service

router = APIRouter(tags=["me"])

LimiterDep = Annotated[AuthRateLimiter, Depends(get_rate_limiter)]


@router.get("/me", response_model=MeOut)
async def get_me(auth: AuthDep, db: DbDep) -> MeOut:
    settings_row = await server_service.get_server_settings(db)
    return MeOut(
        user=UserOut.model_validate(auth.user),
        home=server_service.build_home_out(settings_row, auth.role),
    )


@router.post("/me/delete", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    auth: AuthDep,
    _limit: ActionLimitDep,
    body: DeleteAccountIn,
    db: DbDep,
    settings: SettingsDep,
    limiter: LimiterDep,
) -> Response:
    """Delete the caller's own account. Needs the password; the last owner gets 409."""
    email = auth.user.email
    limiter.check_login(email, settings)  # shares the failed-password budget with login
    valid, _new_hash = await asyncio.to_thread(
        verify_password, body.password, auth.user.password_hash
    )
    if not valid:
        limiter.record_login_failure(email)
        raise member_service.wrong_password()
    await member_service.delete_own_account(db, auth.user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
