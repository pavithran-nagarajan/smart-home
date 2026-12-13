from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.api.deps import DbDep, get_current_user
from app.models import Home, HomeMember, User
from app.schemas.home import HomeOut
from app.schemas.user import MeOut, UserOut

router = APIRouter(tags=["me"])


@router.get("/me", response_model=MeOut)
async def get_me(user: Annotated[User, Depends(get_current_user)], db: DbDep) -> MeOut:
    rows = (
        await db.execute(
            select(Home, HomeMember.role)
            .join(HomeMember, HomeMember.home_id == Home.id)
            .where(HomeMember.user_id == user.id)
            .order_by(HomeMember.created_at, Home.id)
        )
    ).all()
    homes = [
        HomeOut(id=h.id, name=h.name, role="owner" if role == "owner" else "member")
        for h, role in rows
    ]
    return MeOut(user=UserOut.model_validate(user), homes=homes)
