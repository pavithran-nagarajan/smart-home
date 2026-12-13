from fastapi import APIRouter, Request, Response

from app.core.errors import AppError
from app.schemas.server import ServerInfoOut

router = APIRouter(tags=["server"])


@router.get("/server-info", response_model=ServerInfoOut)
async def server_info(request: Request, response: Response) -> ServerInfoOut:
    """Unauthenticated answer for the app's "Register my server" check (design 5.1a).

    Values come from app.state, loaded once at start-up; no database access per request.
    """
    server_id = getattr(request.app.state, "server_id", None)
    if server_id is None:
        raise AppError("service_unavailable", "Server is starting, try again.", 503)
    response.headers["Cache-Control"] = "no-store"
    return ServerInfoOut(server_id=server_id)
