from collections.abc import AsyncIterator

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db.session import create_engine, get_db
from app.main import create_app
from tests.api.conftest import REGISTER_BODY, bearer, register_user

ADMIN = "/api/v1/server/registration"
PUBLIC = "/api/v1/auth/registration"
REGISTER = "/api/v1/auth/register"
CLOSED = "Registration is closed on this server."


async def owner_and_member(api: httpx.AsyncClient) -> tuple[dict[str, object], dict[str, object]]:
    owner = await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    return owner, member


async def test_owner_get_defaults_to_open_unlocked(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    r = await api.get(ADMIN, headers=bearer(owner["access_token"]))
    assert r.status_code == 200
    assert r.json() == {"open": True, "locked": False}
    assert r.headers["cache-control"] == "no-store"


async def test_owner_put_off_then_on_and_idempotent(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    for _ in range(2):  # idempotent
        r = await api.put(ADMIN, json={"open": False}, headers=h)
        assert r.status_code == 200
        assert r.json() == {"open": False, "locked": False}
    assert (await api.get(ADMIN, headers=h)).json() == {"open": False, "locked": False}
    again = await api.put(ADMIN, json={"open": True}, headers=h)
    assert again.json() == {"open": True, "locked": False}


async def test_switch_survives_a_new_app_instance(api: httpx.AsyncClient, db_url: str) -> None:
    owner = await register_user(api)
    await api.put(ADMIN, json={"open": False}, headers=bearer(owner["access_token"]))

    engine = create_engine(db_url)  # a "restart": new app, new engine, same database file
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def _db() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app = create_app()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: Settings()
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as fresh:
            assert (await fresh.get(PUBLIC)).json() == {"open": False}
            r = await fresh.post(REGISTER, json={**REGISTER_BODY, "email": "new@example.com"})
            assert r.status_code == 403
    finally:
        await engine.dispose()


async def test_locked_by_environment(api: httpx.AsyncClient, app_settings: Settings) -> None:
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    app_settings.registration_enabled = False
    got = await api.get(ADMIN, headers=h)
    assert got.json() == {"open": False, "locked": True}
    put = await api.put(ADMIN, json={"open": True}, headers=h)
    assert put.status_code == 409
    assert put.json()["error"] == {
        "code": "registration_locked",
        "message": "Registration is locked off by the server setting REGISTRATION_ENABLED=false. "
        "Change it on the server to use this switch.",
    }
    assert (
        await api.post(REGISTER, json={**REGISTER_BODY, "email": "n@example.com"})
    ).status_code == 403
    assert (await api.get(PUBLIC)).json() == {"open": False}
    app_settings.registration_enabled = True  # nothing was changed by the refused PUT
    assert (await api.get(ADMIN, headers=h)).json() == {"open": True, "locked": False}


async def test_switch_off_refuses_before_email_lookup_login_still_works(
    api: httpx.AsyncClient,
) -> None:
    owner = await register_user(api)
    await api.put(ADMIN, json={"open": False}, headers=bearer(owner["access_token"]))
    taken = await api.post(REGISTER, json=REGISTER_BODY)  # an email that already exists
    assert taken.status_code == 403
    assert taken.json()["error"] == {"code": "registration_disabled", "message": CLOSED}
    fresh = await api.post(REGISTER, json={**REGISTER_BODY, "email": "new@example.com"})
    assert fresh.status_code == 403
    login = await api.post(
        "/api/v1/auth/login", json={"email": "priya@example.com", "password": "a-long-password"}
    )
    assert login.status_code == 200


async def test_switch_on_again_registers_as_member(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    await api.put(ADMIN, json={"open": False}, headers=h)
    await api.put(ADMIN, json={"open": True}, headers=h)
    r = await api.post(REGISTER, json={**REGISTER_BODY, "email": "new@example.com"})
    assert r.status_code == 201
    assert r.json()["home"]["role"] == "member"


async def test_public_status_needs_no_token_and_has_exact_shape(api: httpx.AsyncClient) -> None:
    r = await api.get(PUBLIC)
    assert r.status_code == 200
    assert r.json() == {"open": True}
    assert r.headers["cache-control"] == "no-store"


async def test_public_status_is_counted_by_the_ip_limiter(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 2
    assert (await api.get(PUBLIC)).status_code == 200
    assert (await api.get(PUBLIC)).status_code == 200
    r = await api.get(PUBLIC)
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "rate_limited"
    assert "retry-after" in r.headers


async def test_member_gets_403_on_get_and_put_even_with_a_bad_body(
    api: httpx.AsyncClient,
) -> None:
    _, member = await owner_and_member(api)
    h = bearer(member["access_token"])
    for r in (
        await api.get(ADMIN, headers=h),
        await api.put(ADMIN, json={"open": False}, headers=h),
        await api.put(ADMIN, json={"open": "maybe"}, headers=h),
    ):
        assert r.status_code == 403
        assert r.json()["error"] == {
            "code": "forbidden",
            "message": "Only an owner of this home can do this.",
        }
    assert (await api.get(PUBLIC)).json() == {"open": True}  # unchanged


async def test_put_validation_and_auth(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    for body in ({}, {"open": "yes"}, {"open": 1}, {"open": True, "x": 1}):
        r = await api.put(ADMIN, json=body, headers=h)
        assert r.status_code == 422, body
    assert (await api.put(ADMIN, json={"open": False})).status_code == 401
    assert (await api.get(ADMIN)).status_code == 401


async def test_put_is_action_rate_limited(api: httpx.AsyncClient, app_settings: Settings) -> None:
    app_settings.member_actions_per_minute = 3
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    for _ in range(3):
        assert (await api.put(ADMIN, json={"open": True}, headers=h)).status_code == 200
    r = await api.put(ADMIN, json={"open": True}, headers=h)
    assert r.status_code == 429
    assert "retry-after" in r.headers
