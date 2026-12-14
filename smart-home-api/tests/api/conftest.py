from collections.abc import AsyncIterator, Iterator

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.rate_limit import reset_rate_limiters
from app.db.session import get_db
from app.main import create_app


@pytest.fixture(autouse=True)
def _reset_rate_limiter() -> Iterator[None]:
    reset_rate_limiters()
    yield
    reset_rate_limiters()


@pytest.fixture
def app_settings() -> Settings:
    """Mutable settings instance served to the app; tests may change attributes."""
    return Settings()


@pytest.fixture
async def api(db_engine: AsyncEngine, app_settings: Settings) -> AsyncIterator[httpx.AsyncClient]:
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _db() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app = create_app()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: app_settings
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


REGISTER_BODY = {
    "name": "Priya Sharma",
    "email": "priya@example.com",
    "password": "a-long-password",
}


async def register_user(api: httpx.AsyncClient, **overrides: object) -> dict[str, object]:
    body = {**REGISTER_BODY, **overrides}
    r = await api.post("/api/v1/auth/register", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, object] = r.json()
    return data


def bearer(token: object) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
