from fastapi import APIRouter

from app.api.deps import HomeAccessDep
from app.schemas.home import HomeOut

router = APIRouter(prefix="/homes", tags=["homes"])


@router.get("/{home_id}", response_model=HomeOut)
async def get_home(access: HomeAccessDep) -> HomeOut:
    return HomeOut(id=access.home.id, name=access.home.name, role=access.role)
