import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import health
from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.db.migrations_check import MigrationsNotAppliedError, ensure_migrated
from app.db.session import ensure_sqlite_dir, get_engine

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    ensure_sqlite_dir(get_settings().database_url)
    try:
        await ensure_migrated(get_engine())
    except MigrationsNotAppliedError as exc:
        logger.critical("%s", exc)
        raise
    yield


def create_app() -> FastAPI:
    app = FastAPI(title="Smart Home API", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(health.router)
    app.include_router(api_router)
    return app


app = create_app()
