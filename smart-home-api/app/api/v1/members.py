import uuid

from fastapi import APIRouter, Response, status

from app.api.deps import ActionLimitDep, DbDep, OwnerDep
from app.schemas.member import MemberOut, MemberRoleIn, MembersOut
from app.services import member_service

router = APIRouter(prefix="/members", tags=["members"])


@router.get("", response_model=MembersOut)
async def list_members(owner: OwnerDep, db: DbDep, response: Response) -> MembersOut:
    response.headers["Cache-Control"] = "no-store"
    return await member_service.list_members(db, owner.user.id, owner.role)


@router.patch("/{user_id}", response_model=MemberOut)
async def change_role(
    user_id: uuid.UUID, body: MemberRoleIn, owner: OwnerDep, _limit: ActionLimitDep, db: DbDep
) -> MemberOut:
    return await member_service.change_role(db, owner.user.id, user_id, body.role)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_member(
    user_id: uuid.UUID, owner: OwnerDep, _limit: ActionLimitDep, db: DbDep
) -> Response:
    await member_service.delete_member(db, owner.user.id, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
