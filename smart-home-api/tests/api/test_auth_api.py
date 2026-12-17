import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.core.security import hash_token
from app.models import Session, User
from tests.api.conftest import REGISTER_BODY, bearer, register_user

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
LOGOUT = "/api/v1/auth/logout"
BAD_LOGIN = {"error": {"code": "invalid_credentials", "message": "Email or password is incorrect"}}


async def test_register_201(api: httpx.AsyncClient, db_engine: AsyncEngine) -> None:
    r = await api.post(REGISTER, json={**REGISTER_BODY, "phone": "+919876543210"})
    assert r.status_code == 201
    body = r.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == "priya@example.com"
    assert body["user"]["phone"] == "+919876543210"
    assert "password" not in str(body)
    assert body["home"]["name"] == "Priya's Home"
    assert body["home"]["role"] == "owner"
    assert body["expires_at"] is None  # sign-ins never expire (ADR 0014)
    async with async_sessionmaker(db_engine)() as s:
        stored = (await s.execute(select(Session.token_hash))).scalar_one()
    assert stored == hash_token(body["access_token"])
    assert stored != body["access_token"]


async def test_register_normalises_and_empty_phone(api: httpx.AsyncClient) -> None:
    body = await register_user(api, email="  PRIYA@Example.COM ", phone="")
    assert body["user"]["email"] == "priya@example.com"  # type: ignore[index]
    assert body["user"]["phone"] is None  # type: ignore[index]


async def test_register_duplicate_email_409(api: httpx.AsyncClient) -> None:
    await register_user(api)
    r = await api.post(REGISTER, json={**REGISTER_BODY, "email": "PRIYA@example.com"})
    assert r.status_code == 409
    assert r.json() == {
        "error": {"code": "email_taken", "message": "An account with this email already exists."}
    }


async def test_register_disabled_403(api: httpx.AsyncClient, app_settings: Settings) -> None:
    app_settings.registration_enabled = False
    r = await api.post(REGISTER, json=REGISTER_BODY)
    assert r.status_code == 403
    assert r.json()["error"] == {
        "code": "registration_disabled",
        "message": "Registration is closed on this server.",
    }


async def test_register_validation_422(api: httpx.AsyncClient) -> None:
    r = await api.post(
        REGISTER,
        json={"name": "", "email": "nope", "phone": "123", "password": "short", "extra": 1},
    )
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert set(err["fields"]) >= {"name", "email", "phone", "password", "extra"}


async def test_register_singapore_phone_201(api: httpx.AsyncClient) -> None:
    r = await api.post(REGISTER, json={**REGISTER_BODY, "phone": "+6581234567"})
    assert r.status_code == 201
    assert r.json()["user"]["phone"] == "+6581234567"


@pytest.mark.parametrize(
    ("phone", "message"),
    [
        ("+12345678", "Choose India (+91) or Singapore (+65)."),
        ("+123456789012345", "Choose India (+91) or Singapore (+65)."),
        ("+447911123456", "Choose India (+91) or Singapore (+65)."),
        ("919876543210", "Choose India (+91) or Singapore (+65)."),
        ("+91987654321", "Enter a 10-digit phone number for India."),
        ("+91", "Enter a 10-digit phone number for India."),
        ("+658123456", "Enter an 8-digit phone number for Singapore."),
        ("+91 9876543210", "Use digits only, without the country code."),
        ("+91٩٨٧٦٥٤٣٢١٠", "Use digits only, without the country code."),
    ],
)
async def test_register_bad_phone_422(api: httpx.AsyncClient, phone: str, message: str) -> None:
    r = await api.post(REGISTER, json={**REGISTER_BODY, "phone": phone})
    assert r.status_code == 422
    assert r.json() == {
        "error": {
            "code": "validation_error",
            "message": "Some fields are invalid.",
            "fields": {"phone": message},
        }
    }


async def test_register_password_equals_email_422(api: httpx.AsyncClient) -> None:
    r = await api.post(REGISTER, json={**REGISTER_BODY, "password": "PRIYA@example.com"})
    assert r.status_code == 422
    assert "password" in r.json()["error"]["fields"]


async def test_login_200_and_new_session_each_time(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    reg = await register_user(api)
    r1 = await api.post(LOGIN, json={"email": "Priya@Example.com", "password": "a-long-password"})
    r2 = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert r1.status_code == r2.status_code == 200
    assert r1.json()["access_token"] != r2.json()["access_token"]
    assert r1.json()["home"] == reg["home"]
    assert r1.json()["user"]["id"] == reg["user"]["id"]  # type: ignore[index]
    assert r1.json()["expires_at"] is None
    assert set(r1.json()) == {"access_token", "token_type", "expires_at", "user", "home"}
    async with async_sessionmaker(db_engine)() as s:
        n = (await s.execute(select(func.count()).select_from(Session))).scalar_one()
    assert n == 3  # register + 2 logins; earlier sessions stay valid


async def test_login_failures_identical(api: httpx.AsyncClient, db_engine: AsyncEngine) -> None:
    await register_user(api)
    await register_user(api, email="inactive@example.com")
    async with async_sessionmaker(db_engine)() as s:
        u = (await s.execute(select(User).where(User.email == "inactive@example.com"))).scalar_one()
        u.is_active = False
        await s.commit()

    attempts = [
        {"email": "priya@example.com", "password": "wrong-password"},
        {"email": "nobody@example.com", "password": "a-long-password"},
        {"email": "inactive@example.com", "password": "a-long-password"},
    ]
    for payload in attempts:
        r = await api.post(LOGIN, json=payload)
        assert r.status_code == 401
        assert r.json() == BAD_LOGIN
        assert r.headers["www-authenticate"] == "Bearer"


async def test_login_unknown_email_runs_dummy_verify(
    api: httpx.AsyncClient, monkeypatch: object
) -> None:
    import app.services.auth_service as svc
    from app.core.security import DUMMY_HASH

    seen: list[str] = []
    real = svc.verify_password

    def spy(password: str, stored: str) -> tuple[bool, str | None]:
        seen.append(stored)
        return real(password, stored)

    monkeypatch.setattr(svc, "verify_password", spy)  # type: ignore[attr-defined]
    await api.post(LOGIN, json={"email": "nobody@example.com", "password": "whatever1"})
    assert seen == [DUMMY_HASH]


async def test_login_rehashes_outdated_hash(api: httpx.AsyncClient, db_engine: AsyncEngine) -> None:
    from pwdlib import PasswordHash
    from pwdlib.hashers.argon2 import Argon2Hasher

    await register_user(api)
    weak = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8, parallelism=1),)).hash(
        "a-long-password"
    )
    async with async_sessionmaker(db_engine)() as s:
        u = (await s.execute(select(User))).scalar_one()
        u.password_hash = weak
        await s.commit()
    r = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert r.status_code == 200
    async with async_sessionmaker(db_engine)() as s:
        u = (await s.execute(select(User))).scalar_one()
    assert u.password_hash != weak
    assert u.password_hash.startswith("$argon2id$")


async def test_login_validation_422(api: httpx.AsyncClient) -> None:
    r = await api.post(LOGIN, json={"email": "bad", "password": ""})
    assert r.status_code == 422
    assert set(r.json()["error"]["fields"]) == {"email", "password"}


async def test_login_works_when_registration_disabled(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    await register_user(api)
    app_settings.registration_enabled = False
    r = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert r.status_code == 200


async def test_logout_204_then_token_rejected(api: httpx.AsyncClient) -> None:
    reg = await register_user(api)
    other = (
        await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    ).json()
    r = await api.post(LOGOUT, headers=bearer(reg["access_token"]))
    assert r.status_code == 204
    assert r.content == b""
    again = await api.post(LOGOUT, headers=bearer(reg["access_token"]))
    assert again.status_code == 401
    # the other session is unaffected
    assert (await api.post(LOGOUT, headers=bearer(other["access_token"]))).status_code == 204


async def test_logout_bad_or_missing_token_401(api: httpx.AsyncClient) -> None:
    for headers in ({}, bearer("garbage")):
        r = await api.post(LOGOUT, headers=headers)
        assert r.status_code == 401
        assert r.headers["www-authenticate"] == "Bearer"
        assert r.json()["error"]["code"] == "not_authenticated"


async def test_token_still_works_after_old_expiry_and_ends_on_logout(
    api: httpx.AsyncClient,
) -> None:
    from datetime import UTC, datetime, timedelta

    from app.core import clock

    start = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
    t = {"now": start}
    clock.set_clock(lambda: t["now"])
    try:
        reg = await register_user(api)
        t["now"] = start + timedelta(days=181)
        assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 200
        t["now"] = start + timedelta(days=2000)
        assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 200
        assert (await api.post(LOGOUT, headers=bearer(reg["access_token"]))).status_code == 204
        assert (await api.get("/api/v1/me", headers=bearer(reg["access_token"]))).status_code == 401
    finally:
        clock.reset_clock()
