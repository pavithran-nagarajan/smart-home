from fastapi import APIRouter

from app.api.v1 import auth, home, me, members, registration, server_info

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(home.router)
api_router.include_router(server_info.router)
api_router.include_router(members.router)
api_router.include_router(registration.router)
