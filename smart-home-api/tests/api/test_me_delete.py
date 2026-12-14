import asyncio
import logging
import uuid

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.core.rate_limit import reset_rate_limiters
from app.models import HomeMember, ServerSettings, Session, User
from tests.api.conftest import bearer, register_user

DELETE = "/api/v1/me/delete"
LOGIN = "/api/v1/auth/login"
PASSWORD = "a-long-password"


def uid(reg: dict[str, object]) -> str:
    return str(reg["user"]["id"])  # type: ignore[index]


async def set_role(engine: AsyncEngine, user_id: str, role: str) -> None:
    async with async_sessionmaker(engine)() as s:
        await s.execute(
            update(HomeMember).where(HomeMember.user_id == uuid.UUID(user_id)).values(role=role)
        )
        await s.commit()


async def count_rows(engine: AsyncEngine, model: type, col: object, user_id: str) -> int:
    async with async_sessionmaker(engine)() as s:
        return (
            await s.execute(
                select(func.count()).select_from(model).where(col == uuid.UUID(user_id))  # type: ignore[arg-type]
            )
        ).scalar_one()


async def two_people(api: httpx.AsyncClient) -> tuple[dict[str, object], dict[str, object]]:
    owner = await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    return owner, member


async def test_member_deletes_own_account_and_all_sessions_die(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    _, member = await two_people(api)
    second = await api.post(LOGIN, json={"email": "ravi@example.com", "password": PASSWORD})
    r = await api.post(DELETE, json={"password": PASSWORD}, headers=bearer(member["access_token"]))
    assert r.status_code == 204
    assert r.content == b""
    for token in (member["access_token"], second.json()["access_token"]):
        assert (await api.get("/api/v1/me", headers=bearer(token))).status_code == 401
    assert await count_rows(db_engine, User, User.id, uid(member)) == 0
    assert await count_rows(db_engine, HomeMember, HomeMember.user_id, uid(member)) == 0
    assert await count_rows(db_engine, Session, Session.user_id, uid(member)) == 0
    login = await api.post(LOGIN, json={"email": "ravi@example.com", "password": PASSWORD})
    assert login.status_code == 401


async def test_owner_with_another_owner_can_delete(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owner, member = await two_people(api)
    await set_role(db_engine, uid(member), "owner")
    r = await api.post(DELETE, json={"password": PASSWORD}, headers=bearer(owner["access_token"]))
    assert r.status_code == 204
    still = await api.get("/api/v1/me", headers=bearer(member["access_token"]))
    assert still.json()["home"]["role"] == "owner"


async def test_last_owner_gets_409_and_nothing_is_deleted(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owner, _ = await two_people(api)
    r = await api.post(DELETE, json={"password": PASSWORD}, headers=bearer(owner["access_token"]))
    assert r.status_code == 409
    assert r.json() == {
        "error": {
            "code": "last_owner",
            "message": "A home needs at least one owner. "
            "Make someone else an owner before you delete your account.",
        }
    }
    assert await count_rows(db_engine, User, User.id, uid(owner)) == 1
    assert (await api.get("/api/v1/me", headers=bearer(owner["access_token"]))).status_code == 200


async def test_wrong_password_403_is_counted_and_6th_attempt_is_429_also_for_login(
    api: httpx.AsyncClient,
) -> None:
    _, member = await two_people(api)
    h = bearer(member["access_token"])
    for _ in range(5):
        r = await api.post(DELETE, json={"password": "wrong-password"}, headers=h)
        assert r.status_code == 403
        assert r.json()["error"] == {
            "code": "wrong_password",
            "message": "That password is incorrect.",
        }
    sixth = await api.post(DELETE, json={"password": PASSWORD}, headers=h)
    assert sixth.status_code == 429
    assert int(sixth.headers["retry-after"]) >= 1
    login = await api.post(LOGIN, json={"email": "ravi@example.com", "password": PASSWORD})
    assert login.status_code == 429
    # the token still works: wrong_password never signs the user out
    assert (await api.get("/api/v1/me", headers=h)).status_code == 200


async def test_failed_logins_count_against_delete_too(api: httpx.AsyncClient) -> None:
    _, member = await two_people(api)
    for _ in range(5):
        await api.post(LOGIN, json={"email": "ravi@example.com", "password": "nope-nope-nope"})
    r = await api.post(DELETE, json={"password": PASSWORD}, headers=bearer(member["access_token"]))
    assert r.status_code == 429


async def test_missing_or_empty_or_extra_password_422(api: httpx.AsyncClient) -> None:
    _, member = await two_people(api)
    h = bearer(member["access_token"])
    for body in ({}, {"password": ""}, {"password": "x" * 129}, {"password": PASSWORD, "a": 1}):
        r = await api.post(DELETE, json=body, headers=h)
        assert r.status_code == 422, body
        assert r.json()["error"]["code"] == "validation_error"
    assert (await api.get("/api/v1/me", headers=h)).status_code == 200


async def test_second_call_with_same_token_is_401(api: httpx.AsyncClient) -> None:
    _, member = await two_people(api)
    h = bearer(member["access_token"])
    assert (await api.post(DELETE, json={"password": PASSWORD}, headers=h)).status_code == 204
    again = await api.post(DELETE, json={"password": PASSWORD}, headers=h)
    assert again.status_code == 401
    assert again.json()["error"]["code"] == "not_authenticated"


async def test_requires_auth(api: httpx.AsyncClient) -> None:
    r = await api.post(DELETE, json={"password": PASSWORD})
    assert r.status_code == 401


async def test_wrong_password_never_takes_the_lock(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    _, member = await two_people(api)

    async def version() -> int:
        async with async_sessionmaker(db_engine)() as s:
            return (await s.execute(select(ServerSettings.members_version))).scalar_one()

    before = await version()
    r = await api.post(
        DELETE, json={"password": "wrong-password"}, headers=bearer(member["access_token"])
    )
    assert r.status_code == 403
    assert await version() == before
    ok = await api.post(DELETE, json={"password": PASSWORD}, headers=bearer(member["access_token"]))
    assert ok.status_code == 204
    assert await version() == before + 1


async def test_action_rate_limit_applies_before_validation(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.member_actions_per_minute = 2
    _, member = await two_people(api)
    h = bearer(member["access_token"])
    # the per-email failure budget (5) is not what stops us here
    for _ in range(2):
        assert (
            await api.post(DELETE, json={"password": "bad-bad-bad"}, headers=h)
        ).status_code == 403
    limited = await api.post(DELETE, json={}, headers=h)
    assert limited.status_code == 429


async def test_request_body_and_password_are_not_logged(
    api: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await two_people(api)
    secret = "super-secret-password-123"
    with caplog.at_level(logging.DEBUG):
        await api.post(DELETE, json={"password": secret}, headers=bearer(member["access_token"]))
    assert secret not in caplog.text


# ---- races -----------------------------------------------------------------------------------


async def test_two_last_owners_delete_themselves_at_once_one_owner_remains(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    for _ in range(20):
        reset_rate_limiters()
        await set_role(db_engine, uid(a), "owner")
        await set_role(db_engine, uid(b), "owner")
        results = await asyncio.gather(
            api.post(DELETE, json={"password": PASSWORD}, headers=bearer(a["access_token"])),
            api.post(DELETE, json={"password": PASSWORD}, headers=bearer(b["access_token"])),
        )
        assert sorted(r.status_code for r in results) == [204, 409]
        async with async_sessionmaker(db_engine)() as s:
            owners = (
                await s.execute(
                    select(func.count()).select_from(HomeMember).where(HomeMember.role == "owner")
                )
            ).scalar_one()
        assert owners == 1
        # put the deleted one back for the next round: re-register under the same email
        loser_is_a = results[0].status_code == 409
        deleted, email, name = (
            (b, "ravi@example.com", "Ravi Kumar")
            if loser_is_a
            else (
                a,
                "priya@example.com",
                "Priya Sharma",
            )
        )
        fresh = await register_user(api, name=name, email=email)
        if deleted is a:
            a = fresh
        else:
            b = fresh
        reset_rate_limiters()


async def test_step_down_racing_self_delete_keeps_an_owner(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    for _ in range(20):
        reset_rate_limiters()
        await set_role(db_engine, uid(a), "owner")
        await set_role(db_engine, uid(b), "owner")
        step, delete = await asyncio.gather(
            api.patch(
                f"/api/v1/members/{uid(a)}",
                json={"role": "member"},
                headers=bearer(a["access_token"]),
            ),
            api.post(DELETE, json={"password": PASSWORD}, headers=bearer(b["access_token"])),
        )
        assert (step.status_code, delete.status_code) in ((409, 204), (200, 409))
        async with async_sessionmaker(db_engine)() as s:
            owners = (
                await s.execute(
                    select(func.count()).select_from(HomeMember).where(HomeMember.role == "owner")
                )
            ).scalar_one()
        assert owners >= 1
        if delete.status_code == 204:
            b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
