"""Extra probes on PATCH /me and PATCH /home (tester audit, 2026-12-16)."""

import logging
import uuid

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.models import User
from tests.api.conftest import bearer, register_user

ME = "/api/v1/me"
HOME = "/api/v1/home"
LOGIN = "/api/v1/auth/login"
PASSWORD = "a-long-password"
OTHER = {"name": "Ravi Kumar", "email": "ravi@example.com"}


async def raw(api: httpx.AsyncClient, path: str, who: dict[str, object], content: str):
    return await api.patch(
        path,
        content=content,
        headers={**bearer(who["access_token"]), "Content-Type": "application/json"},
    )


# ---- no account probing ----------------------------------------------------------------------


async def test_wrong_password_answers_the_same_for_taken_and_free_email(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    await register_user(api, **OTHER)
    taken = await api.patch(
        ME,
        json={"email": "ravi@example.com", "current_password": "wrong-wrong"},
        headers=bearer(me["access_token"]),
    )
    free = await api.patch(
        ME,
        json={"email": "nobody@example.com", "current_password": "wrong-wrong"},
        headers=bearer(me["access_token"]),
    )
    assert (taken.status_code, taken.json()) == (free.status_code, free.json())
    assert taken.status_code == 403


async def test_missing_password_answers_the_same_for_taken_and_free_email(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    await register_user(api, **OTHER)
    a = await api.patch(ME, json={"email": "ravi@example.com"}, headers=bearer(me["access_token"]))
    b = await api.patch(ME, json={"email": "free@example.com"}, headers=bearer(me["access_token"]))
    assert (a.status_code, a.json()) == (b.status_code, b.json()) and a.status_code == 422


async def test_409_does_not_count_as_a_failed_password(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    await register_user(api, **OTHER)
    for _ in range(8):
        r = await api.patch(
            ME,
            json={"email": "ravi@example.com", "current_password": PASSWORD},
            headers=bearer(me["access_token"]),
        )
        assert r.status_code == 409
    ok = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert ok.status_code == 200


async def test_failed_patch_budget_is_the_login_budget_in_both_directions(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    for _ in range(5):
        r = await api.post(LOGIN, json={"email": "priya@example.com", "password": "wrong-wrong"})
        assert r.status_code == 401
    r = await api.patch(
        ME,
        json={"email": "new@example.com", "current_password": PASSWORD},
        headers=bearer(me["access_token"]),
    )
    assert r.status_code == 429


async def test_name_only_edit_works_while_locked_out_of_passwords(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    for _ in range(5):
        await api.post(LOGIN, json={"email": "priya@example.com", "password": "wrong-wrong"})
    r = await api.patch(ME, json={"name": "Still Me"}, headers=bearer(me["access_token"]))
    assert r.status_code == 200


# ---- validation and no secrets in answers or logs --------------------------------------------


@pytest.mark.parametrize(
    "body",
    [
        {"name": 5},
        {"name": ["a"]},
        {"email": 5},
        {"email": ["a@b.co"]},
        {"phone": 5},
        {"phone": True},
        {"phone": {"a": 1}},
        {"current_password": 5},
        {"current_password": "x" * 129},
        {"unknown": 1},
        {"name": None},
        {"email": None},
    ],
)
async def test_wrong_types_are_422_not_500(api: httpx.AsyncClient, body: dict[str, object]) -> None:
    me = await register_user(api)
    r = await api.patch(ME, json=body, headers=bearer(me["access_token"]))
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "validation_error"


@pytest.mark.parametrize("content", ["[]", '"x"', "null", "{", ""])
async def test_non_object_bodies_are_422(api: httpx.AsyncClient, content: str) -> None:
    me = await register_user(api)
    r = await raw(api, ME, me, content)
    assert r.status_code == 422, r.text
    r = await raw(api, HOME, me, content)
    assert r.status_code == 422, r.text


async def test_422_never_echoes_the_password_back(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    secret = "s3cret-pass-phrase-xyz"
    for body in (
        {"email": "not-an-email", "current_password": secret},
        {"password": secret},  # an extra key whose value is the secret
        {"name": "", "current_password": secret},
        {"current_password": secret + "x" * 200},
    ):
        r = await api.patch(ME, json=body, headers=bearer(me["access_token"]))
        assert r.status_code == 422
        assert secret not in r.text


async def test_secrets_never_reach_the_log_even_on_errors(
    api: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    me = await register_user(api)
    secret = "s3cret-pass-phrase-xyz"
    with caplog.at_level(logging.DEBUG):
        await api.patch(
            ME,
            json={"email": "bad", "current_password": secret},
            headers=bearer(me["access_token"]),
        )
        await api.patch(
            ME,
            json={"email": "x@example.com", "current_password": secret},
            headers=bearer(me["access_token"]),
        )
        await api.patch(ME, json={"password": secret}, headers=bearer(me["access_token"]))
    assert secret not in caplog.text


async def test_failed_edit_leaves_the_response_to_get_me_identical(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    before = (await api.get(ME, headers=bearer(me["access_token"]))).json()
    await api.patch(
        ME,
        json={"name": "Changed", "phone": "bad", "email": "new@example.com"},
        headers=bearer(me["access_token"]),
    )
    assert (await api.get(ME, headers=bearer(me["access_token"]))).json() == before


async def test_email_change_keeps_the_old_login_dead_and_sessions_alive(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    other_session = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    tok = other_session.json()["access_token"]
    r = await api.patch(
        ME,
        json={"email": "NEW@Example.com", "current_password": PASSWORD},
        headers=bearer(me["access_token"]),
    )
    assert r.status_code == 200 and r.json()["user"]["email"] == "new@example.com"
    old = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert old.status_code == 401
    assert (await api.get(ME, headers=bearer(tok))).json()["user"]["email"] == "new@example.com"


async def test_deleted_user_token_is_401_for_both_patches(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await register_user(api)
    member = await register_user(api, **OTHER)
    async with async_sessionmaker(db_engine)() as s:
        await s.execute(delete(User).where(User.id == uuid.UUID(str(member["user"]["id"]))))  # type: ignore[index]
        await s.commit()
    h = bearer(member["access_token"])
    assert (await api.patch(ME, json={"name": "x"}, headers=h)).status_code == 401
    assert (await api.patch(HOME, json={"name": "x"}, headers=h)).status_code == 401


# ---- PATCH /home -----------------------------------------------------------------------------


@pytest.mark.parametrize("content", ["{}", "[]", '{"name": 5}', '{"name": ""}', '{"x": 1}', ""])
async def test_member_is_403_for_every_kind_of_bad_body_and_nothing_changes(
    api: httpx.AsyncClient, content: str
) -> None:
    owner = await register_user(api)
    member = await register_user(api, **OTHER)
    r = await raw(api, HOME, member, content)
    assert r.status_code == 403, (content, r.text)
    assert r.json()["error"]["code"] == "forbidden"
    me = await api.get(ME, headers=bearer(owner["access_token"]))
    assert me.json()["home"]["name"] == owner["home"]["name"]  # type: ignore[index]


@pytest.mark.parametrize("content", ["{"])
async def test_member_is_403_even_for_malformed_json(api: httpx.AsyncClient, content: str) -> None:
    await register_user(api)
    member = await register_user(api, **OTHER)
    r = await raw(api, HOME, member, content)
    assert r.status_code == 403, (content, r.text)


@pytest.mark.parametrize("name", [5, ["a"], {"a": 1}, True])
async def test_home_name_wrong_types_are_422(api: httpx.AsyncClient, name: object) -> None:
    owner = await register_user(api)
    r = await api.patch(HOME, json={"name": name}, headers=bearer(owner["access_token"]))
    assert r.status_code == 422, r.text


async def test_home_name_boundaries_and_unicode(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    h = bearer(owner["access_token"])
    assert (await api.patch(HOME, json={"name": "x" * 100}, headers=h)).status_code == 200
    assert (await api.patch(HOME, json={"name": "x" * 101}, headers=h)).status_code == 422
    # 100 characters made of 4-byte code points still fit.
    assert (await api.patch(HOME, json={"name": "\U0001f3e0" * 100}, headers=h)).status_code == 200
    blank = await api.patch(HOME, json={"name": "   "}, headers=h)
    assert blank.status_code == 422  # non-breaking and em spaces count as blank
