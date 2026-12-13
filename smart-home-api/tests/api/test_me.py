import uuid

import httpx
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.models import HomeMember
from tests.api.conftest import REGISTER_BODY, bearer, register_user

LOGIN = "/api/v1/auth/login"


async def test_first_registration_is_owner_with_home_name(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    home = reg["home"]
    assert isinstance(home, dict)
    assert home["role"] == "owner"
    assert home["name"] == "Priya's Home"
    assert uuid.UUID(home["server_id"])
    assert set(home) == {"server_id", "name", "role"}


async def test_second_registration_is_member_same_home(api: httpx.AsyncClient) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    assert b["home"] == {**a["home"], "role": "member"}  # type: ignore[dict-item]


async def test_me_returns_user_and_home(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    r = await api.get("/api/v1/me", headers=bearer(reg["access_token"]))
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"user", "home"}
    assert body["user"] == reg["user"]
    assert body["home"] == reg["home"]


async def test_login_and_me_return_same_home(api: httpx.AsyncClient) -> None:
    await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    r = await api.post(LOGIN, json={"email": "ravi@example.com", "password": "a-long-password"})
    assert r.status_code == 200
    me = await api.get("/api/v1/me", headers=bearer(r.json()["access_token"]))
    assert me.json()["home"] == r.json()["home"] == b["home"]


async def test_me_requires_auth(api: httpx.AsyncClient) -> None:
    for headers in ({}, bearer("garbage")):
        r = await api.get("/api/v1/me", headers=headers)
        assert r.status_code == 401
        assert r.headers["www-authenticate"] == "Bearer"
        assert r.json()["error"]["code"] == "not_authenticated"


async def test_me_after_logout_is_401(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    out = await api.post("/api/v1/auth/logout", headers=bearer(reg["access_token"]))
    assert out.status_code == 204
    assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 401


async def test_removed_membership_is_rejected(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    async with async_sessionmaker(db_engine)() as s:
        # delete Ravi's membership row only (the member, not the owner)
        await s.execute(delete(HomeMember).where(HomeMember.role == "member"))
        await s.commit()
    r = await api.get("/api/v1/me", headers=bearer(b["access_token"]))
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"
    login = await api.post(LOGIN, json={"email": "ravi@example.com", "password": "a-long-password"})
    assert login.status_code == 401
    assert login.json() == {
        "error": {"code": "invalid_credentials", "message": "Email or password is incorrect"}
    }


async def test_homes_route_is_gone(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    expected = {"error": {"code": "not_found", "message": "Not found."}}
    for headers in ({}, bearer(reg["access_token"])):
        r = await api.get(f"/api/v1/homes/{uuid.uuid4()}", headers=headers)
        assert r.status_code == 404
        assert r.json() == expected


async def test_concurrent_first_registrations_one_owner(api: httpx.AsyncClient) -> None:
    import asyncio

    results = await asyncio.gather(
        *(
            api.post(
                "/api/v1/auth/register",
                json={**REGISTER_BODY, "email": f"u{i}@example.com"},
            )
            for i in range(3)
        )
    )
    roles = sorted(r.json()["home"]["role"] for r in results)
    assert roles == ["member", "member", "owner"]
