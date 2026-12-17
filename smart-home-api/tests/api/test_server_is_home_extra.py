"""Risk-focused API tests for the one-server-one-home change (T26-T28)."""

import asyncio
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

import app.db.session as session_mod
from app.core.config import Settings
from app.main import create_app
from app.models import HomeMember, User
from tests.api.conftest import REGISTER_BODY, bearer, register_user

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
PASSWORD = "a-long-password"


def _error_shape(r: httpx.Response) -> None:
    body = r.json()
    assert set(body) == {"error"}
    assert {"code", "message"} <= set(body["error"])
    assert set(body["error"]) <= {"code", "message", "fields"}
    assert "Traceback" not in r.text


@pytest.fixture
def fresh_engine_caches() -> AsyncIterator[None]:
    session_mod.get_engine.cache_clear()
    session_mod.get_sessionmaker.cache_clear()
    yield  # type: ignore[misc]
    session_mod.get_engine.cache_clear()
    session_mod.get_sessionmaker.cache_clear()


# ---- server-info ----------------------------------------------------------------------------


async def test_server_info_503_uniform_when_not_started(api: httpx.AsyncClient) -> None:
    """The `api` fixture skips the lifespan, so app.state.server_id is absent."""
    r = await api.get("/api/v1/server-info")
    assert r.status_code == 503
    _error_shape(r)
    assert r.json()["error"]["code"] == "service_unavailable"


async def test_server_info_wrong_method_and_junk_auth(
    db_engine: AsyncEngine, fresh_engine_caches: None
) -> None:
    app_ = create_app()
    async with (
        app_.router.lifespan_context(app_),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app_), base_url="http://t") as c,
    ):
        for method in ("POST", "PUT", "DELETE", "PATCH"):
            r = await c.request(method, "/api/v1/server-info")
            assert r.status_code == 405, method
            _error_shape(r)
        # a junk or malformed Authorization header must not turn a public endpoint into a 401
        for headers in (
            {"Authorization": "Bearer garbage"},
            {"Authorization": "Basic Zm9vOmJhcg=="},
            {"Authorization": ""},
        ):
            r = await c.get("/api/v1/server-info", headers=headers)
            assert r.status_code == 200, headers
        # unknown query parameters are ignored
        assert (await c.get("/api/v1/server-info?x=1&token=abc")).status_code == 200
    await session_mod.get_engine().dispose()


async def test_server_info_is_a_startup_copy_and_never_touches_the_db(
    db_engine: AsyncEngine, fresh_engine_caches: None
) -> None:
    app_ = create_app()
    async with (
        app_.router.lifespan_context(app_),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app_), base_url="http://t") as c,
    ):
        before = (await c.get("/api/v1/server-info")).json()
        async with db_engine.begin() as conn:
            await conn.execute(text("DELETE FROM server_settings"))
        after = await c.get("/api/v1/server-info")
    await session_mod.get_engine().dispose()
    assert after.status_code == 200
    assert after.json() == before


async def test_server_info_does_not_use_up_the_auth_rate_limit(
    db_engine: AsyncEngine, fresh_engine_caches: None
) -> None:
    app_ = create_app()
    async with (
        app_.router.lifespan_context(app_),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app_), base_url="http://t") as c,
    ):
        for _ in range(40):
            assert (await c.get("/api/v1/server-info")).status_code == 200
        # the per-IP auth budget (20/min) is untouched by the 40 calls above
        r = await c.post(REGISTER, json=REGISTER_BODY)
        assert r.status_code == 201
        info = (await c.get("/api/v1/server-info")).json()
        assert info["server_id"] == r.json()["home"]["server_id"]
        # nothing about the household appears, now that a home exists
        text_ = (await c.get("/api/v1/server-info")).text
        assert "Priya" not in text_ and "priya@example.com" not in text_
        assert set(info) == {"product", "api_version", "server_id"}
    await session_mod.get_engine().dispose()


async def test_server_info_not_disclosed_in_openapi_as_authenticated(
    api: httpx.AsyncClient,
) -> None:
    spec = (await api.get("/openapi.json")).json()
    assert not any("homes" in p for p in spec["paths"])
    op = spec["paths"]["/api/v1/server-info"]["get"]
    assert "security" not in op
    assert "security" in spec["paths"]["/api/v1/me"]["get"]


# ---- /homes removed -------------------------------------------------------------------------


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "PATCH", "DELETE"])
async def test_homes_paths_all_404_uniform(api: httpx.AsyncClient, method: str) -> None:
    reg = await register_user(api)
    for path in ("/api/v1/homes", f"/api/v1/homes/{uuid.uuid4()}", "/api/v1/homes/not-a-uuid"):
        for headers in ({}, bearer(reg["access_token"])):
            r = await api.request(method, path, headers=headers)
            assert r.status_code == 404, (method, path)
            assert r.json() == {"error": {"code": "not_found", "message": "Not found."}}


# ---- registration: owner assignment ---------------------------------------------------------


async def test_failed_registrations_do_not_take_the_owner_slot(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    # 422 first
    r = await api.post(REGISTER, json={**REGISTER_BODY, "password": "short"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM home_members"))).scalar_one() == 0
        assert (
            await conn.execute(text("SELECT home_name FROM server_settings"))
        ).scalar_one() is None
    first = await register_user(api)
    assert first["home"]["role"] == "owner"  # type: ignore[index]
    # duplicate email (different case) is a 409 and creates nothing
    dup = await api.post(REGISTER, json={**REGISTER_BODY, "email": "PRIYA@example.com"})
    assert dup.status_code == 409
    _error_shape(dup)
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM users"))).scalar_one() == 1
        assert (await conn.execute(text("SELECT count(*) FROM home_members"))).scalar_one() == 1
        assert (await conn.execute(text("SELECT count(*) FROM sessions"))).scalar_one() == 1


async def test_duplicate_email_on_a_fresh_server_leaves_owner_slot_free_for_next(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    """Two simultaneous registrations with the same email on a fresh server: one 201 (owner),
    the rest 409; exactly one user, one membership, one owner."""
    results = await asyncio.gather(*(api.post(REGISTER, json=REGISTER_BODY) for _ in range(6)))
    codes = sorted(r.status_code for r in results)
    assert codes == [201, 409, 409, 409, 409, 409]
    winner = next(r for r in results if r.status_code == 201)
    assert winner.json()["home"]["role"] == "owner"
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM users"))).scalar_one() == 1
        assert (
            await conn.execute(text("SELECT count(*) FROM home_members WHERE role='owner'"))
        ).scalar_one() == 1


async def test_many_concurrent_registrations_invariants(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    n = 10
    results = await asyncio.gather(
        *(
            api.post(REGISTER, json={**REGISTER_BODY, "email": f"u{i}@example.com"})
            for i in range(n)
        )
    )
    assert [r.status_code for r in results] == [201] * n, [
        r.text for r in results if r.status_code != 201
    ]
    roles = [r.json()["home"]["role"] for r in results]
    assert roles.count("owner") == 1 and roles.count("member") == n - 1
    # every response shows the same server id and the same home name
    assert len({r.json()["home"]["server_id"] for r in results}) == 1
    assert len({r.json()["home"]["name"] for r in results}) == 1
    owner_name = next(r for r in results if r.json()["home"]["role"] == "owner").json()["user"][
        "name"
    ]
    assert results[0].json()["home"]["name"] == f"{owner_name.split()[0]}'s Home"
    async with async_sessionmaker(db_engine)() as s:
        users = (await s.execute(select(func.count()).select_from(User))).scalar_one()
        members = (await s.execute(select(func.count()).select_from(HomeMember))).scalar_one()
    assert users == members == n  # invariant: every user has a membership row
    # and every issued token works
    for r in results:
        me = await api.get("/api/v1/me", headers=bearer(r.json()["access_token"]))
        assert me.status_code == 200


async def test_concurrent_logins_and_me_calls_do_not_fail_with_locked_db(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    """Read-then-write transactions (login, the throttled touch) racing on SQLite WAL."""
    app_settings.auth_rate_limit_per_minute = 1000
    app_settings.session_touch_interval_minutes = 0  # every authenticated call writes
    await register_user(api)
    tokens = [
        (await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})).json()[
            "access_token"
        ]
        for _ in range(3)
    ]
    jobs = [
        api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD}) for _ in range(8)
    ]
    jobs += [api.get("/api/v1/me", headers=bearer(t)) for t in tokens for _ in range(5)]
    results = await asyncio.gather(*jobs)
    bad = [(r.status_code, r.text) for r in results if r.status_code != 200]
    assert not bad, bad


async def test_owner_removed_then_new_registration_is_owner_and_old_member_unchanged(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(delete(HomeMember).where(HomeMember.role == "owner"))
        await s.commit()
    # the old owner is locked out, the member is untouched
    assert (await api.get("/api/v1/me", headers=bearer(a["access_token"]))).status_code == 401
    assert (await api.get("/api/v1/me", headers=bearer(b["access_token"]))).json()["home"][
        "role"
    ] == "member"
    c = await register_user(api, name="Sita Rao", email="sita@example.com")
    assert c["home"]["role"] == "owner"  # type: ignore[index]
    assert c["home"]["name"] == "Priya's Home"  # type: ignore[index]  # name already claimed


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("  Priya   Sharma  ", "Priya's Home"),
        ("Zoë Müller", "Zoë's Home"),
        ("A" * 100, ("A" * 100 + "'s Home")[:100]),
        ("O'Brien Pat", "O'Brien's Home"),
    ],
)
async def test_home_name_from_first_word(api: httpx.AsyncClient, name: str, expected: str) -> None:
    reg = await register_user(api, name=name)
    assert reg["home"]["name"] == expected  # type: ignore[index]
    assert len(reg["home"]["name"]) <= 100  # type: ignore[index]


# ---- REGISTRATION_ENABLED -------------------------------------------------------------------


async def test_registration_disabled_creates_nothing_and_login_still_works(
    api: httpx.AsyncClient, app_settings: Settings, db_engine: AsyncEngine
) -> None:
    app_settings.registration_enabled = False
    r = await api.post(REGISTER, json=REGISTER_BODY)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "registration_disabled"
    _error_shape(r)
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM users"))).scalar_one() == 0
        assert (
            await conn.execute(text("SELECT home_name FROM server_settings"))
        ).scalar_one() is None
    # enable, register the owner, disable again: the owner still logs in, newcomers are refused
    app_settings.registration_enabled = True
    await register_user(api)
    app_settings.registration_enabled = False
    assert (
        await api.post(REGISTER, json={**REGISTER_BODY, "email": "late@example.com"})
    ).status_code == 403
    ok = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert ok.status_code == 200
    assert ok.json()["home"]["role"] == "owner"
    assert (
        await api.get("/api/v1/me", headers=bearer(ok.json()["access_token"]))
    ).status_code == 200


async def test_registration_disabled_is_checked_before_validation_and_email_lookup(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    """A disabled server must not reveal whether an email exists (no 409)."""
    await register_user(api)
    app_settings.registration_enabled = False
    r = await api.post(REGISTER, json=REGISTER_BODY)  # same email as the existing account
    assert r.status_code == 403


# ---- auth dependency requires membership ----------------------------------------------------


async def test_logout_requires_membership_and_does_not_revoke_for_outsider(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(delete(HomeMember).where(HomeMember.role == "member"))
        await s.commit()
    r = await api.post("/api/v1/auth/logout", headers=bearer(b["access_token"]))
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"
    async with db_engine.connect() as conn:
        revoked = (
            await conn.execute(text("SELECT count(*) FROM sessions WHERE revoked_at IS NOT NULL"))
        ).scalar_one()
    assert revoked == 0


async def test_membership_restored_restores_access(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    uid = b["user"]["id"]  # type: ignore[index]
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM home_members WHERE role='member'"))
    assert (await api.get("/api/v1/me", headers=bearer(b["access_token"]))).status_code == 401
    async with db_engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO home_members VALUES (:u,'member','2026-12-13 10:00:00.000000')"),
            {"u": uuid.UUID(uid).hex},
        )
    assert (await api.get("/api/v1/me", headers=bearer(b["access_token"]))).status_code == 200


async def test_no_membership_login_failures_count_toward_email_lockout(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    await register_user(api)
    await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM home_members WHERE role='member'"))
    good = {"email": "ravi@example.com", "password": PASSWORD}
    for _ in range(5):
        assert (await api.post(LOGIN, json=good)).status_code == 401
    assert (await api.post(LOGIN, json=good)).status_code == 429  # same as any failing login


async def test_no_membership_login_is_indistinguishable_from_wrong_password(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await register_user(api)
    await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM home_members WHERE role='member'"))
    a = await api.post(LOGIN, json={"email": "ravi@example.com", "password": PASSWORD})
    b = await api.post(LOGIN, json={"email": "ravi@example.com", "password": "wrong-password-1"})
    c = await api.post(LOGIN, json={"email": "nobody@example.com", "password": PASSWORD})
    assert (
        (a.status_code, a.json(), dict(a.headers).get("www-authenticate"))
        == (
            b.status_code,
            b.json(),
            dict(b.headers).get("www-authenticate"),
        )
        == (c.status_code, c.json(), dict(c.headers).get("www-authenticate"))
    )
    # and no session was created for the locked-out login
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM sessions"))).scalar_one() == 2


async def test_user_deleted_cascades_membership(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    a = await register_user(api)
    async with db_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users"))
    assert (await api.get("/api/v1/me", headers=bearer(a["access_token"]))).status_code == 401
    async with db_engine.connect() as conn:
        assert (await conn.execute(text("SELECT count(*) FROM home_members"))).scalar_one() == 0
    # the next person on the server becomes the owner again
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    assert b["home"]["role"] == "owner"  # type: ignore[index]


# ---- response contract / uniform errors -----------------------------------------------------


async def test_auth_and_me_responses_have_exact_keys_and_no_leaks(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    assert set(reg) == {"access_token", "token_type", "expires_at", "user", "home"}
    assert set(reg["home"]) == {"server_id", "name", "role"}  # type: ignore[arg-type]
    assert "password" not in str(reg).lower().replace("password_", "")
    assert "id" not in reg["home"]  # type: ignore[operator]  # the old homes.id is gone
    me = (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).json()
    assert "homes" not in me and "password_hash" not in me["user"]


@pytest.mark.parametrize(
    ("method", "path", "kwargs", "status"),
    [
        ("GET", "/api/v1/me", {}, 401),
        ("GET", "/api/v1/nothing", {}, 404),
        ("POST", "/api/v1/me", {}, 405),
        ("POST", REGISTER, {"json": {}}, 422),
        (
            "POST",
            REGISTER,
            {"content": b"not json", "headers": {"content-type": "application/json"}},
            422,
        ),
        ("POST", LOGIN, {"json": {"email": "nope", "password": ""}}, 422),
        ("POST", "/api/v1/auth/logout", {}, 401),
    ],
)
async def test_error_format_is_uniform(
    api: httpx.AsyncClient, method: str, path: str, kwargs: dict[str, object], status: int
) -> None:
    r = await api.request(method, path, **kwargs)  # type: ignore[arg-type]
    assert r.status_code == status
    _error_shape(r)
    if status == 401:
        assert r.headers["www-authenticate"] == "Bearer"


async def test_rate_limit_settings_unchanged_defaults() -> None:
    s = Settings()
    assert s.auth_rate_limit_per_minute == 20
    assert s.login_fails_per_email == 5
    assert s.registration_enabled is True
