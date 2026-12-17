from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.api.deps import get_current_session, get_current_user
from app.core import clock
from app.core.config import Settings, get_settings
from app.core.errors import register_error_handlers
from app.db.session import get_db
from app.models import HomeMember, Session, User
from app.schemas.auth import RegisterIn
from app.services.auth_service import register

T0 = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
SETTINGS = Settings()


class Clock:
    def __init__(self, start: datetime) -> None:
        self.t = start

    def __call__(self) -> datetime:
        return self.t

    def advance(self, **kw: float) -> None:
        self.t += timedelta(**kw)


@pytest.fixture
def fake_clock() -> Iterator[Clock]:
    c = Clock(T0)
    clock.set_clock(c)
    yield c
    clock.reset_clock()


@pytest.fixture
async def api(db_engine: AsyncEngine, fake_clock: Clock) -> AsyncIterator[httpx.AsyncClient]:
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _db() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app = FastAPI()
    register_error_handlers(app)

    @app.get("/whoami")
    async def whoami(user: User = Depends(get_current_user)) -> dict[str, str]:  # noqa: B008
        return {"email": user.email}

    @app.get("/sid")
    async def sid(s: Session = Depends(get_current_session)) -> dict[str, str]:  # noqa: B008
        return {"id": str(s.id)}

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: SETTINGS
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        yield c


@pytest.fixture
async def token(db: AsyncSession, fake_clock: Clock) -> str:
    data = RegisterIn(name="Priya", email="p@example.com", password="a-long-password")
    result = await register(db, data, SETTINGS, fake_clock())
    return result.token


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def load(db_engine: AsyncEngine) -> Session:
    async with async_sessionmaker(db_engine)() as s:
        return (await s.execute(select(Session))).scalar_one()


async def assert_401(resp: httpx.Response) -> None:
    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"
    assert resp.json() == {
        "error": {"code": "not_authenticated", "message": "Please sign in again."}
    }


async def test_valid_token(api: httpx.AsyncClient, token: str) -> None:
    r = await api.get("/whoami", headers=auth(token))
    assert r.status_code == 200
    assert r.json() == {"email": "p@example.com"}


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": ""},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer "},
        {"Authorization": "Basic abc"},
        {"Authorization": "abc"},
        {"Authorization": "Bearer garbage"},
    ],
)
async def test_missing_or_malformed_or_unknown(
    api: httpx.AsyncClient, token: str, headers: dict[str, str]
) -> None:
    await assert_401(await api.get("/whoami", headers=headers))


async def test_revoked(api: httpx.AsyncClient, db_engine: AsyncEngine, token: str) -> None:
    async with async_sessionmaker(db_engine)() as s:
        row = (await s.execute(select(Session))).scalar_one()
        row.revoked_at = T0
        await s.commit()
    await assert_401(await api.get("/whoami", headers=auth(token)))


async def test_inactive_user(api: httpx.AsyncClient, db_engine: AsyncEngine, token: str) -> None:
    async with async_sessionmaker(db_engine)() as s:
        user = (await s.execute(select(User))).scalar_one()
        user.is_active = False
        await s.commit()
    await assert_401(await api.get("/whoami", headers=auth(token)))


async def test_valid_after_ten_years_without_use(
    api: httpx.AsyncClient, token: str, fake_clock: Clock
) -> None:
    fake_clock.advance(days=3650)
    assert (await api.get("/whoami", headers=auth(token))).status_code == 200


async def test_valid_after_ten_years_of_regular_use(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str, fake_clock: Clock
) -> None:
    for _ in range(40):  # every 90 days, past the old idle and cap limits
        fake_clock.advance(days=90)
        assert (await api.get("/whoami", headers=auth(token))).status_code == 200
    assert (await load(db_engine)).expires_at is None


async def test_new_session_has_no_expiry(db_engine: AsyncEngine, token: str) -> None:
    assert (await load(db_engine)).expires_at is None


async def test_touch_is_throttled_and_leaves_expiry_null(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str, fake_clock: Clock
) -> None:
    fake_clock.advance(minutes=59)
    assert (await api.get("/whoami", headers=auth(token))).status_code == 200
    row = await load(db_engine)
    assert row.last_used_at == T0
    assert row.expires_at is None

    fake_clock.advance(minutes=1)  # exactly 60 minutes since last use
    assert (await api.get("/whoami", headers=auth(token))).status_code == 200
    row = await load(db_engine)
    assert row.last_used_at == fake_clock()
    assert row.expires_at is None


async def test_row_with_past_expiry_is_rejected(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str
) -> None:
    """A row that expired before migration 0004 stays ended."""
    async with async_sessionmaker(db_engine)() as s:
        r = (await s.execute(select(Session))).scalar_one()
        r.expires_at = T0 - timedelta(seconds=1)
        await s.commit()
    await assert_401(await api.get("/whoami", headers=auth(token)))


async def test_row_with_future_expiry_is_valid_until_then(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str, fake_clock: Clock
) -> None:
    async with async_sessionmaker(db_engine)() as s:
        r = (await s.execute(select(Session))).scalar_one()
        r.expires_at = T0 + timedelta(days=1)
        await s.commit()
    fake_clock.advance(hours=23)
    assert (await api.get("/whoami", headers=auth(token))).status_code == 200
    assert (await load(db_engine)).expires_at == T0 + timedelta(days=1)  # never rewritten
    fake_clock.advance(hours=1)  # exactly at expires_at
    await assert_401(await api.get("/whoami", headers=auth(token)))


async def test_revoked_after_long_time_is_rejected(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str, fake_clock: Clock
) -> None:
    fake_clock.advance(days=400)
    assert (await api.get("/whoami", headers=auth(token))).status_code == 200
    async with async_sessionmaker(db_engine)() as s:
        row = (await s.execute(select(Session))).scalar_one()
        row.revoked_at = fake_clock()
        await s.commit()
    await assert_401(await api.get("/whoami", headers=auth(token)))


async def test_current_session_dependency(api: httpx.AsyncClient, token: str) -> None:
    r = await api.get("/sid", headers=auth(token))
    assert r.status_code == 200
    assert "id" in r.json()


async def test_user_without_membership_is_rejected(
    api: httpx.AsyncClient, db_engine: AsyncEngine, token: str
) -> None:
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(delete(HomeMember))
        await s.commit()
    await assert_401(await api.get("/whoami", headers=auth(token)))
