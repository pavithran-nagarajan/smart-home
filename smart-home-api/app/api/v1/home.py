import json

from fastapi import APIRouter, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from app.api.deps import ActionLimitDep, DbDep, NowDep, OwnerDep
from app.schemas.home import HomeOut, HomeUpdateIn
from app.services import server_service

router = APIRouter(tags=["home"])


async def _read_body(request: Request) -> HomeUpdateIn:
    """Parse the body by hand so the owner check (a dependency) runs before any 422."""
    try:
        payload = json.loads(await request.body())
    except ValueError as exc:  # includes UnicodeDecodeError and JSONDecodeError
        raise RequestValidationError(
            [{"type": "json_invalid", "loc": ("body",), "msg": "JSON decode error", "input": {}}]
        ) from exc
    try:
        return HomeUpdateIn.model_validate(payload)
    except ValidationError as exc:
        raise RequestValidationError(
            [{**e, "loc": ("body", *e["loc"])} for e in exc.errors()]
        ) from exc


@router.patch("/home", response_model=HomeOut)
async def rename_home(
    request: Request, auth: OwnerDep, _limit: ActionLimitDep, db: DbDep, now: NowDep
) -> HomeOut:
    """Rename the home. Owners only; checked again under the household lock."""
    body = await _read_body(request)
    return await server_service.rename_home(db, auth.user.id, body.name, now)
