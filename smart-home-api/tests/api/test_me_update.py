import asyncio
import logging
import uuid

import httpx
import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.core.rate_limit import reset_rate_limiters
from app.models import User
from tests.api.conftest import bearer, register_user

ME = "/api/v1/me"
LOGIN = "/api/v1/auth/login"
PASSWORD = "a-long-password"
OTHER = {"name": "Ravi Kumar", "email": "ravi@example.com"}


async def patch(api: httpx.AsyncClient, user: dict[str, object], body: dict[str, object]):
    return await api.patch(ME, json=body, headers=bearer(user["access_token"]))


def field_error(r: httpx.Response, field: str) -> str:
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "validation_error"
    return str(r.json()["error"]["fields"][field])


# ---- happy paths -----------------------------------------------------------------------------


async def test_name_only_and_response_shape_equals_get_me(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    r = await patch(api, me, {"name": "  Asha Rao  "})
    assert r.status_code == 200
    assert r.json()["user"]["name"] == "Asha Rao"
    assert r.json() == (await api.get(ME, headers=bearer(me["access_token"]))).json()
    assert r.json()["home"]["role"] == "owner"


@pytest.mark.parametrize("phone", ["+919876543210", "+6581234567"])
async def test_phone_set_for_both_countries(api: httpx.AsyncClient, phone: str) -> None:
    me = await register_user(api)
    r = await patch(api, me, {"phone": phone})
    assert r.status_code == 200
    assert r.json()["user"]["phone"] == phone


@pytest.mark.parametrize("cleared", [None, "", "   "])
async def test_phone_cleared_with_null_or_blank(api: httpx.AsyncClient, cleared: object) -> None:
    me = await register_user(api, phone="+919876543210")
    r = await patch(api, me, {"phone": cleared})
    assert r.status_code == 200
    assert r.json()["user"]["phone"] is None


async def test_email_change_with_password_then_login_uses_new_email(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    r = await patch(api, me, {"email": " Asha.Rao@Example.com ", "current_password": PASSWORD})
    assert r.status_code == 200
    assert r.json()["user"]["email"] == "asha.rao@example.com"
    ok = await api.post(LOGIN, json={"email": "asha.rao@example.com", "password": PASSWORD})
    assert ok.status_code == 200
    old = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert old.status_code == 401


async def test_several_fields_at_once_and_sessions_are_kept(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    second = (
        await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    ).json()
    r = await patch(
        api,
        me,
        {
            "name": "Asha",
            "email": "asha@example.com",
            "phone": "+6581234567",
            "current_password": PASSWORD,
        },
    )
    assert r.status_code == 200
    user = r.json()["user"]
    assert (user["name"], user["email"], user["phone"]) == (
        "Asha",
        "asha@example.com",
        "+6581234567",
    )
    for token in (me["access_token"], second["access_token"]):
        assert (await api.get(ME, headers=bearer(token))).status_code == 200


async def test_empty_body_is_a_no_op(api: httpx.AsyncClient) -> None:
    me = await register_user(api, phone="+919876543210")
    before = (await api.get(ME, headers=bearer(me["access_token"]))).json()
    r = await patch(api, me, {})
    assert r.status_code == 200
    assert r.json() == before


async def test_same_email_in_another_case_is_not_a_change(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    r = await patch(api, me, {"email": "PRIYA@example.com"})
    assert r.status_code == 200
    assert r.json()["user"]["email"] == "priya@example.com"


async def test_current_password_without_email_change_is_ignored_and_not_counted(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    for _ in range(6):
        r = await patch(api, me, {"name": "Asha", "current_password": "wrong-wrong"})
        assert r.status_code == 200
    login = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert login.status_code == 200


# ---- validation ------------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["", "   "])
async def test_blank_name(api: httpx.AsyncClient, name: str) -> None:
    me = await register_user(api)
    assert field_error(await patch(api, me, {"name": name}), "name") == "Enter your name."


async def test_name_null_and_too_long(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    assert field_error(await patch(api, me, {"name": None}), "name") == "Enter your name."
    r = await patch(api, me, {"name": "x" * 101})
    assert field_error(r, "name") == "Name must be at most 100 characters."
    assert (await patch(api, me, {"name": "x" * 100})).status_code == 200


async def test_invalid_email_null_and_too_long(api: httpx.AsyncClient) -> None:
    me = await register_user(api)
    for bad in ("not-an-email", "", None, 5):
        r = await patch(api, me, {"email": bad, "current_password": PASSWORD})
        assert field_error(r, "email") == "Enter a valid email address."
    long_email = "a" * 250 + "@example.com"
    r = await patch(api, me, {"email": long_email, "current_password": PASSWORD})
    assert field_error(r, "email") == "Email must be at most 254 characters."


@pytest.mark.parametrize(
    ("phone", "message"),
    [
        ("+4412345678", "Choose India (+91) or Singapore (+65)."),
        ("9876543210", "Choose India (+91) or Singapore (+65)."),
        ("+91 98765 4321", "Use digits only, without the country code."),
        ("+91987654321x", "Use digits only, without the country code."),
        ("+9198765432", "Enter a 10-digit phone number for India."),
        ("+65812345", "Enter an 8-digit phone number for Singapore."),
        ("+658123456789", "Enter an 8-digit phone number for Singapore."),
    ],
)
async def test_phone_rules(api: httpx.AsyncClient, phone: str, message: str) -> None:
    me = await register_user(api)
    assert field_error(await patch(api, me, {"phone": phone}), "phone") == message


async def test_extra_key_is_422_and_validation_failure_changes_nothing(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    r = await patch(api, me, {"name": "Changed", "phone": "123"})
    assert r.status_code == 422
    assert (await patch(api, me, {"role": "owner"})).status_code == 422
    after = (await api.get(ME, headers=bearer(me["access_token"]))).json()
    assert after["user"]["name"] == "Priya Sharma"


async def test_email_change_without_password_is_422_on_current_password(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    for body in (
        {"email": "new@example.com"},
        {"email": "new@example.com", "current_password": ""},
        {"email": "new@example.com", "current_password": None},
    ):
        r = await patch(api, me, body)
        assert (
            field_error(r, "current_password")
            == "Enter your current password to change your email."
        )


async def test_email_equal_to_password_is_422(api: httpx.AsyncClient) -> None:
    me = await register_user(api, password="Same-As-Email@example.com")
    r = await patch(
        api,
        me,
        {"email": "same-as-email@example.com", "current_password": "Same-As-Email@example.com"},
    )
    assert field_error(r, "email") == "Your email must not be the same as your password."


# ---- password and limits ---------------------------------------------------------------------


async def test_wrong_password_403_is_counted_and_6th_attempt_429_also_blocks_login(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    for _ in range(5):
        r = await patch(api, me, {"email": "new@example.com", "current_password": "wrong-wrong"})
        assert r.status_code == 403
        assert r.json()["error"] == {
            "code": "wrong_password",
            "message": "That password is incorrect.",
        }
    sixth = await patch(api, me, {"email": "new@example.com", "current_password": PASSWORD})
    assert sixth.status_code == 429
    assert sixth.json()["error"]["code"] == "rate_limited"
    assert int(sixth.headers["retry-after"]) >= 1
    login = await api.post(LOGIN, json={"email": "priya@example.com", "password": PASSWORD})
    assert login.status_code == 429
    assert (await api.get(ME, headers=bearer(me["access_token"]))).status_code == 200


async def test_action_limit_applies_to_the_31st_write(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    me = await register_user(api)
    for _ in range(app_settings.member_actions_per_minute):
        assert (await patch(api, me, {})).status_code == 200
    r = await patch(api, me, {})
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "rate_limited"


async def test_requires_auth(api: httpx.AsyncClient) -> None:
    r = await api.patch(ME, json={"name": "A"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"


async def test_body_is_not_logged(api: httpx.AsyncClient, caplog: pytest.LogCaptureFixture) -> None:
    me = await register_user(api)
    secret = "super-secret-password-123"
    with caplog.at_level(logging.DEBUG):
        await patch(api, me, {"email": "new@example.com", "current_password": secret})
    assert secret not in caplog.text


# ---- duplicates and races --------------------------------------------------------------------


async def test_email_of_another_account_is_409_in_any_case_and_nothing_changes(
    api: httpx.AsyncClient,
) -> None:
    me = await register_user(api)
    await register_user(api, **OTHER)
    r = await patch(
        api, me, {"name": "Changed", "email": "RAVI@example.com", "current_password": PASSWORD}
    )
    assert r.status_code == 409
    assert r.json()["error"] == {
        "code": "email_taken",
        "message": "An account with this email already exists.",
    }
    after = (await api.get(ME, headers=bearer(me["access_token"]))).json()["user"]
    assert (after["name"], after["email"]) == ("Priya Sharma", "priya@example.com")


async def test_two_users_changing_to_the_same_email_one_wins(api: httpx.AsyncClient) -> None:
    a = await register_user(api)
    b = await register_user(api, **OTHER)
    body = {"email": "shared@example.com", "current_password": PASSWORD}
    results = await asyncio.gather(patch(api, a, body), patch(api, b, body))
    assert sorted(r.status_code for r in results) == [200, 409]


async def test_user_deleted_between_auth_and_update_is_401(
    api: httpx.AsyncClient, db_engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await register_user(api)
    from app.services import user_service

    real = user_service.update_me

    async def delete_first(db, user_id, values, now):  # type: ignore[no-untyped-def]
        async with async_sessionmaker(db_engine)() as s:
            await s.execute(delete(User).where(User.id == user_id))
            await s.commit()
        await real(db, user_id, values, now)

    monkeypatch.setattr(user_service, "update_me", delete_first)
    r = await patch(api, me, {"name": "Ghost"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"


async def test_old_stored_phone_is_kept_when_phone_is_absent(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    me = await register_user(api)
    uid = uuid.UUID(str(me["user"]["id"]))  # type: ignore[index]
    async with async_sessionmaker(db_engine)() as s:
        user = (await s.execute(select(User).where(User.id == uid))).scalar_one()
        user.phone = "+44123"
        await s.commit()
    r = await patch(api, me, {"name": "Asha"})
    assert r.status_code == 200
    assert r.json()["user"]["phone"] == "+44123"


async def test_member_can_edit_own_details(api: httpx.AsyncClient) -> None:
    await register_user(api)
    member = await register_user(api, **OTHER)
    r = await patch(api, member, {"name": "Ravi K"})
    assert r.status_code == 200
    assert r.json()["home"]["role"] == "member"


def test_reset_helper_is_importable() -> None:
    reset_rate_limiters()
