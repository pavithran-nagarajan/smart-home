import uuid

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.models import HomeMember, ServerSettings
from tests.api.conftest import bearer, register_user

HOME = "/api/v1/home"
ME = "/api/v1/me"
PASSWORD = "a-long-password"


async def owner_and_member(api: httpx.AsyncClient) -> tuple[dict[str, object], dict[str, object]]:
    owner = await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    return owner, member


async def rename(api: httpx.AsyncClient, who: dict[str, object], body: object) -> httpx.Response:
    return await api.patch(HOME, json=body, headers=bearer(who["access_token"]))


async def test_owner_renames_and_everyone_sees_it(api: httpx.AsyncClient) -> None:
    owner, member = await owner_and_member(api)
    r = await rename(api, owner, {"name": "  Rao Family  "})
    assert r.status_code == 200
    assert r.json() == {
        "server_id": owner["home"]["server_id"],  # type: ignore[index]
        "name": "Rao Family",
        "role": "owner",
    }
    seen = await api.get(ME, headers=bearer(member["access_token"]))
    assert seen.json()["home"]["name"] == "Rao Family"
    login = await api.post(
        "/api/v1/auth/login", json={"email": "ravi@example.com", "password": PASSWORD}
    )
    assert login.json()["home"]["name"] == "Rao Family"
    info = await api.get("/api/v1/server-info")
    assert "Rao Family" not in info.text


async def test_same_name_is_still_200(api: httpx.AsyncClient) -> None:
    owner, _ = await owner_and_member(api)
    name = owner["home"]["name"]  # type: ignore[index]
    r = await rename(api, owner, {"name": name})
    assert r.status_code == 200
    assert r.json()["name"] == name


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"name": ""}, "Enter a name for your home."),
        ({"name": "   "}, "Enter a name for your home."),
        ({"name": None}, "Enter a name for your home."),
        ({"name": "x" * 101}, "Home name must be at most 100 characters."),
    ],
)
async def test_name_validation(
    api: httpx.AsyncClient, body: dict[str, object], message: str
) -> None:
    owner, _ = await owner_and_member(api)
    r = await rename(api, owner, body)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"
    assert r.json()["error"]["fields"]["name"] == message


async def test_missing_name_and_extra_key_are_422(api: httpx.AsyncClient) -> None:
    owner, _ = await owner_and_member(api)
    assert (await rename(api, owner, {})).status_code == 422
    assert (await rename(api, owner, {"name": "A", "x": 1})).status_code == 422
    assert (await rename(api, owner, {"name": "x" * 100})).status_code == 200


async def test_member_gets_403_even_with_an_invalid_body(api: httpx.AsyncClient) -> None:
    _, member = await owner_and_member(api)
    for body in ({"name": "Mine"}, {"name": ""}, {}):
        r = await rename(api, member, body)
        assert r.status_code == 403
        assert r.json()["error"] == {
            "code": "forbidden",
            "message": "Only an owner of this home can do this.",
        }


async def test_requires_auth(api: httpx.AsyncClient) -> None:
    r = await api.patch(HOME, json={"name": "A"})
    assert r.status_code == 401


async def test_owner_demoted_meanwhile_gets_403_under_the_lock(
    api: httpx.AsyncClient, db_engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner, _ = await owner_and_member(api)
    from app.services import member_service

    real = member_service.lock_household

    async def demote_then_lock(db):  # type: ignore[no-untyped-def]
        async with async_sessionmaker(db_engine)() as s:
            await s.execute(
                update(HomeMember)
                .where(HomeMember.user_id == uuid.UUID(str(owner["user"]["id"])))  # type: ignore[index]
                .values(role="member")
            )
            await s.commit()
        await real(db)

    monkeypatch.setattr(member_service, "lock_household", demote_then_lock)
    r = await rename(api, owner, {"name": "Hijacked"})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"
    async with async_sessionmaker(db_engine)() as s:
        name = (await s.execute(select(ServerSettings.home_name))).scalar_one()
    assert name != "Hijacked"


async def test_members_version_is_bumped(api: httpx.AsyncClient, db_engine: AsyncEngine) -> None:
    owner, _ = await owner_and_member(api)

    async def version() -> int:
        async with async_sessionmaker(db_engine)() as s:
            return (await s.execute(select(ServerSettings.members_version))).scalar_one()

    before = await version()
    assert (await rename(api, owner, {"name": "New"})).status_code == 200
    assert await version() == before + 1


async def test_rate_limit_applies(api: httpx.AsyncClient, app_settings: Settings) -> None:
    app_settings.member_actions_per_minute = 2
    owner, _ = await owner_and_member(api)
    for _ in range(2):
        assert (await rename(api, owner, {"name": "N"})).status_code == 200
    r = await rename(api, owner, {"name": "N"})
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "rate_limited"
