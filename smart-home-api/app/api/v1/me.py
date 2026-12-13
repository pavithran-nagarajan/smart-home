from fastapi import APIRouter

from app.api.deps import AuthDep, DbDep
from app.schemas.user import MeOut, UserOut
from app.services import server_service

router = APIRouter(tags=["me"])


@router.get("/me", response_model=MeOut)
async def get_me(auth: AuthDep, db: DbDep) -> MeOut:
    settings_row = await server_service.get_server_settings(db)
    return MeOut(
        user=UserOut.model_validate(auth.user),
        home=server_service.build_home_out(settings_row, auth.role),
    )
