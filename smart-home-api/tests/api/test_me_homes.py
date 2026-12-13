import uuid

import httpx

from tests.api.conftest import bearer, register_user


async def test_me_returns_user_and_one_home(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    r = await api.get("/api/v1/me", headers=bearer(reg["access_token"]))
    assert r.status_code == 200
    body = r.json()
    assert body["user"] == reg["user"]
    assert body["homes"] == [reg["home"]]
    assert len(body["homes"]) == 1
    assert body["homes"][0]["name"] == "Priya's Home"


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


async def test_home_member_can_read(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    home_id = reg["home"]["id"]  # type: ignore[index]
    r = await api.get(f"/api/v1/homes/{home_id}", headers=bearer(reg["access_token"]))
    assert r.status_code == 200
    assert r.json() == reg["home"]


async def test_other_users_home_is_404(api: httpx.AsyncClient) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    a_home = a["home"]["id"]  # type: ignore[index]
    r = await api.get(f"/api/v1/homes/{a_home}", headers=bearer(b["access_token"]))
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "not_found", "message": "Not found."}}
    # and B can still read their own
    own = await api.get(f"/api/v1/homes/{b['home']['id']}", headers=bearer(b["access_token"]))  # type: ignore[index]
    assert own.status_code == 200
    assert own.json()["name"] == "Ravi's Home"


async def test_unknown_home_is_404_same_body(api: httpx.AsyncClient) -> None:
    a = await register_user(api)
    r = await api.get(f"/api/v1/homes/{uuid.uuid4()}", headers=bearer(a["access_token"]))
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "not_found", "message": "Not found."}}


async def test_home_requires_auth(api: httpx.AsyncClient) -> None:
    a = await register_user(api)
    url = f"/api/v1/homes/{a['home']['id']}"  # type: ignore[index]
    r = await api.get(url)
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"
    # unauthenticated callers learn nothing about whether the id exists
    r2 = await api.get(f"/api/v1/homes/{uuid.uuid4()}")
    assert r2.status_code == 401
    assert r2.json() == r.json()
