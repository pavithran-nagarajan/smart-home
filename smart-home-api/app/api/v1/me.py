import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.api.deps import ActionLimitDep, AuthDep, DbDep, NowDep, SettingsDep
from app.core.errors import AppError
from app.core.rate_limit import AuthRateLimiter, get_rate_limiter
from app.core.security import verify_password
from app.schemas.member import DeleteAccountIn
from app.schemas.user import MeOut, UpdateMeIn, UserOut
from app.services import member_service, server_service, user_service

router = APIRouter(tags=["me"])

LimiterDep = Annotated[AuthRateLimiter, Depends(get_rate_limiter)]


@router.get("/me", response_model=MeOut)
async def get_me(auth: AuthDep, db: DbDep) -> MeOut:
    settings_row = await server_service.get_server_settings(db)
    return MeOut(
        user=UserOut.model_validate(auth.user),
        home=server_service.build_home_out(settings_row, auth.role),
    )


@router.patch("/me", response_model=MeOut)
async def update_me(
    auth: AuthDep,
    _limit: ActionLimitDep,
    body: UpdateMeIn,
    db: DbDep,
    settings: SettingsDep,
    limiter: LimiterDep,
    now: NowDep,
) -> MeOut:
    """Edit my name, email and phone. A real email change needs the current password."""
    user = auth.user
    sent = body.model_fields_set
    values: dict[str, object] = {}
    if "name" in sent and body.name != user.name:
        values["name"] = body.name
    if "phone" in sent and body.phone != user.phone:
        values["phone"] = body.phone
    if "email" in sent and body.email is not None and body.email != user.email:
        password = body.current_password
        if not password:
            raise AppError(
                "validation_error",
                "Some fields are invalid.",
                422,
                {"current_password": "Enter your current password to change your email."},
            )
        limiter.check_login(user.email, settings)
        valid, _new_hash = await asyncio.to_thread(verify_password, password, user.password_hash)
        if not valid:
            limiter.record_login_failure(user.email)
            raise member_service.wrong_password()
        if body.email.lower() == password.lower():
            raise AppError(
                "validation_error",
                "Some fields are invalid.",
                422,
                {"email": "Your email must not be the same as your password."},
            )
        values["email"] = body.email
    await user_service.update_me(db, user.id, values, now)
    settings_row = await server_service.get_server_settings(db)
    if values:
        await db.refresh(user)
    return MeOut(
        user=UserOut.model_validate(user),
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
