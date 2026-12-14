from fastapi import APIRouter, Response

from app.api.deps import ActionLimitDep, DbDep, NowDep, OwnerDep, SettingsDep
from app.schemas.registration import RegistrationIn, RegistrationOut
from app.services import server_service

router = APIRouter(prefix="/server", tags=["registration"])


@router.get("/registration", response_model=RegistrationOut)
async def get_registration(
    _owner: OwnerDep, db: DbDep, settings: SettingsDep, response: Response
) -> RegistrationOut:
    response.headers["Cache-Control"] = "no-store"
    row = await server_service.get_server_settings(db)
    is_open, locked = server_service.registration_state(settings, row)
    return RegistrationOut(open=is_open, locked=locked)


@router.put("/registration", response_model=RegistrationOut)
async def put_registration(
    body: RegistrationIn,
    _owner: OwnerDep,
    _limit: ActionLimitDep,
    db: DbDep,
    settings: SettingsDep,
    now: NowDep,
    response: Response,
) -> RegistrationOut:
    response.headers["Cache-Control"] = "no-store"
    is_open, locked = await server_service.set_registration_open(db, settings, body.open, now)
    return RegistrationOut(open=is_open, locked=locked)
