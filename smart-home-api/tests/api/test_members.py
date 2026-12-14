import uuid

import httpx
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.models import HomeMember
from tests.api.conftest import bearer, register_user

MEMBERS = "/api/v1/members"


async def set_role(engine: AsyncEngine, user_id: object, role: str) -> None:
    async with async_sessionmaker(engine)() as s:
        await s.execute(
            update(HomeMember)
            .where(HomeMember.user_id == uuid.UUID(str(user_id)))
            .values(role=role)
        )
        await s.commit()


async def two_people(api: httpx.AsyncClient) -> tuple[dict[str, object], dict[str, object]]:
    owner = await register_user(api)
    member = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    return owner, member


# ---- GET -------------------------------------------------------------------------------------


async def test_get_members_shape_for_sole_owner(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    r = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    assert r.status_code == 200
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert set(body) == {"members", "owner_count"}
    assert body["owner_count"] == 1
    me, other = body["members"]
    assert me == {
        "user_id": owner["user"]["id"],  # type: ignore[index]
        "name": "Priya Sharma",
        "email": "priya@example.com",
        "role": "owner",
        "is_you": True,
        "actions": [],
    }
    assert other == {
        "user_id": member["user"]["id"],  # type: ignore[index]
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "role": "member",
        "is_you": False,
        "actions": ["make_owner", "delete"],
    }


async def test_get_members_never_includes_phone(api: httpx.AsyncClient) -> None:
    owner = await register_user(api, phone="+919876543210")
    await register_user(api, name="Ravi", email="ravi@example.com", phone="+919876543211")
    r = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    assert "phone" not in r.text
    assert "98765" not in r.text
    for m in r.json()["members"]:
        assert set(m) == {"user_id", "name", "email", "role", "is_you", "actions"}


async def test_get_members_sort_order_owners_first_then_name_case_insensitive(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    owner = await register_user(api, name="Zed Owner", email="zed@example.com")
    people = {}
    for name in ("bob", "Alice", "dave", "Carol"):
        reg = await register_user(api, name=name, email=f"{name}-{len(people)}@example.com")
        people[f"{name}-{len(people)}"] = reg
    second_owner = await register_user(api, name="Yan Owner", email="yan@example.com")
    await set_role(db_engine, second_owner["user"]["id"], "owner")  # type: ignore[index]
    r = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    names = [m["name"] for m in r.json()["members"]]
    assert names == ["Yan Owner", "Zed Owner", "Alice", "bob", "Carol", "dave"]
    assert r.json()["owner_count"] == 2


async def test_is_you_marks_only_the_caller_and_actions_follow_the_rules(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owner, member = await two_people(api)
    await set_role(db_engine, member["user"]["id"], "owner")  # type: ignore[index]
    r = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    body = r.json()
    assert body["owner_count"] == 2
    by_name = {m["name"]: m for m in body["members"]}
    assert [m["is_you"] for m in body["members"]].count(True) == 1
    assert by_name["Priya Sharma"]["is_you"] is True
    assert by_name["Priya Sharma"]["actions"] == ["make_member"]  # can step down
    assert by_name["Ravi Kumar"]["actions"] == []  # other owner: nothing offered


async def test_member_gets_403_forbidden_with_exact_message(api: httpx.AsyncClient) -> None:
    _, member = await two_people(api)
    r = await api.get(MEMBERS, headers=bearer(member["access_token"]))
    assert r.status_code == 403
    assert r.json() == {
        "error": {"code": "forbidden", "message": "Only an owner of this home can do this."}
    }


async def test_get_members_requires_auth(api: httpx.AsyncClient) -> None:
    for headers in ({}, bearer("garbage")):
        r = await api.get(MEMBERS, headers=headers)
        assert r.status_code == 401
        assert r.json()["error"]["code"] == "not_authenticated"


async def test_role_is_read_live(api: httpx.AsyncClient, db_engine: AsyncEngine) -> None:
    owner, member = await two_people(api)
    await set_role(db_engine, member["user"]["id"], "owner")  # type: ignore[index]
    r = await api.get(MEMBERS, headers=bearer(member["access_token"]))
    assert r.status_code == 200
    await set_role(db_engine, owner["user"]["id"], "member")  # type: ignore[index]
    r = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    assert r.status_code == 403


# ---- PATCH -----------------------------------------------------------------------------------


def url(user_id: object) -> str:
    return f"{MEMBERS}/{user_id}"


def uid(reg: dict[str, object]) -> str:
    return str(reg["user"]["id"])  # type: ignore[index]


async def test_promote_member_returns_member_with_new_actions(
    api: httpx.AsyncClient,
) -> None:
    owner, member = await two_people(api)
    r = await api.patch(
        url(uid(member)), json={"role": "owner"}, headers=bearer(owner["access_token"])
    )
    assert r.status_code == 200
    assert r.json() == {
        "user_id": uid(member),
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "role": "owner",
        "is_you": False,
        "actions": [],
    }
    listing = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    assert listing.json()["owner_count"] == 2
    me = next(m for m in listing.json()["members"] if m["is_you"])
    assert me["actions"] == ["make_member"]  # can now step down


async def test_promotion_takes_effect_on_targets_next_request(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    token = member["access_token"]
    assert (await api.get("/api/v1/me", headers=bearer(token))).json()["home"]["role"] == "member"
    await api.patch(url(uid(member)), json={"role": "owner"}, headers=bearer(owner["access_token"]))
    assert (await api.get("/api/v1/me", headers=bearer(token))).json()["home"]["role"] == "owner"
    assert (await api.get(MEMBERS, headers=bearer(token))).status_code == 200


async def test_promote_is_idempotent(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    first = await api.patch(url(uid(member)), json={"role": "owner"}, headers=h)
    again = await api.patch(url(uid(member)), json={"role": "owner"}, headers=h)
    assert again.status_code == 200
    assert again.json() == first.json()
    self_promote = await api.patch(url(uid(owner)), json={"role": "owner"}, headers=h)
    assert self_promote.status_code == 200
    assert self_promote.json()["role"] == "owner"


async def test_step_down_with_two_owners(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    await api.patch(url(uid(member)), json={"role": "owner"}, headers=h)
    r = await api.patch(url(uid(owner)), json={"role": "member"}, headers=h)
    assert r.status_code == 200
    assert r.json()["role"] == "member"
    assert r.json()["is_you"] is True
    assert r.json()["actions"] == []
    # the role was read live: this token is now a member
    assert (await api.get(MEMBERS, headers=h)).status_code == 403
    me = await api.get("/api/v1/me", headers=h)
    assert me.json()["home"]["role"] == "member"


async def test_last_owner_cannot_step_down(api: httpx.AsyncClient) -> None:
    owner, _ = await two_people(api)
    r = await api.patch(
        url(uid(owner)), json={"role": "member"}, headers=bearer(owner["access_token"])
    )
    assert r.status_code == 409
    assert r.json() == {
        "error": {
            "code": "last_owner",
            "message": "A home needs at least one owner. "
            "Make someone else an owner before you step down.",
        }
    }
    me = await api.get("/api/v1/me", headers=bearer(owner["access_token"]))
    assert me.json()["home"]["role"] == "owner"


async def test_cannot_demote_another_owner(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    await api.patch(url(uid(member)), json={"role": "owner"}, headers=h)
    r = await api.patch(url(uid(member)), json={"role": "member"}, headers=h)
    assert r.status_code == 403
    assert r.json()["error"] == {
        "code": "cannot_change_owner",
        "message": "You can't change another owner's role. Only they can step down.",
    }


async def test_demote_a_member_is_a_no_op_200(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    r = await api.patch(
        url(uid(member)), json={"role": "member"}, headers=bearer(owner["access_token"])
    )
    assert r.status_code == 200
    assert r.json()["role"] == "member"


async def test_patch_unknown_target_404(api: httpx.AsyncClient) -> None:
    owner, _ = await two_people(api)
    r = await api.patch(
        url(uuid.uuid4()), json={"role": "owner"}, headers=bearer(owner["access_token"])
    )
    assert r.status_code == 404
    assert r.json()["error"] == {
        "code": "member_not_found",
        "message": "This person is no longer a member of this home.",
    }


async def test_patch_validation_422(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    bad_uuid = await api.patch(url("not-a-uuid"), json={"role": "owner"}, headers=h)
    bad_role = await api.patch(url(uid(member)), json={"role": "admin"}, headers=h)
    extra = await api.patch(url(uid(member)), json={"role": "owner", "x": 1}, headers=h)
    missing = await api.patch(url(uid(member)), json={}, headers=h)
    for r in (bad_uuid, bad_role, extra, missing):
        assert r.status_code == 422
        assert r.json()["error"]["code"] == "validation_error"


# ---- DELETE ----------------------------------------------------------------------------------


async def test_delete_member_removes_account_sessions_and_membership(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owner, member = await two_people(api)
    second = await api.post(
        "/api/v1/auth/login", json={"email": "ravi@example.com", "password": "a-long-password"}
    )
    other_token = second.json()["access_token"]
    r = await api.delete(url(uid(member)), headers=bearer(owner["access_token"]))
    assert r.status_code == 204
    assert r.content == b""
    for token in (member["access_token"], other_token):  # every device is signed out
        gone = await api.get("/api/v1/me", headers=bearer(token))
        assert gone.status_code == 401
        assert gone.json()["error"]["code"] == "not_authenticated"
    login = await api.post(
        "/api/v1/auth/login", json={"email": "ravi@example.com", "password": "a-long-password"}
    )
    assert login.status_code == 401
    assert login.json()["error"]["message"] == "Email or password is incorrect"
    from sqlalchemy import func, select

    from app.models import Session, User

    async with async_sessionmaker(db_engine)() as s:
        target = uuid.UUID(uid(member))
        for model, col in (
            (User, User.id),
            (HomeMember, HomeMember.user_id),
            (Session, Session.user_id),
        ):
            n = (
                await s.execute(select(func.count()).select_from(model).where(col == target))
            ).scalar_one()
            assert n == 0
    listing = await api.get(MEMBERS, headers=bearer(owner["access_token"]))
    assert [m["name"] for m in listing.json()["members"]] == ["Priya Sharma"]


async def test_cannot_delete_another_owner(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    await api.patch(url(uid(member)), json={"role": "owner"}, headers=h)
    r = await api.delete(url(uid(member)), headers=h)
    assert r.status_code == 403
    assert r.json()["error"] == {
        "code": "cannot_delete_owner",
        "message": "You can't delete another owner's account.",
    }
    assert (await api.get("/api/v1/me", headers=bearer(member["access_token"]))).status_code == 200


async def test_delete_self_via_members_is_refused(api: httpx.AsyncClient) -> None:
    owner, _ = await two_people(api)
    r = await api.delete(url(uid(owner)), headers=bearer(owner["access_token"]))
    assert r.status_code == 403
    assert r.json()["error"] == {
        "code": "use_delete_my_account",
        "message": "To delete your own account, use Delete my account on the Account page.",
    }


async def test_delete_unknown_and_repeated_delete_404(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    unknown = await api.delete(url(uuid.uuid4()), headers=h)
    assert unknown.status_code == 404
    assert (await api.delete(url(uid(member)), headers=h)).status_code == 204
    again = await api.delete(url(uid(member)), headers=h)
    assert again.status_code == 404
    assert again.json()["error"]["code"] == "member_not_found"


async def test_delete_bad_uuid_422(api: httpx.AsyncClient) -> None:
    owner, _ = await two_people(api)
    r = await api.delete(url("nope"), headers=bearer(owner["access_token"]))
    assert r.status_code == 422


# ---- member calling owner endpoints; order of checks -----------------------------------------


async def test_member_gets_403_on_every_endpoint_even_with_bad_body(
    api: httpx.AsyncClient,
) -> None:
    owner, member = await two_people(api)
    h = bearer(member["access_token"])
    target = url(uid(owner))
    calls = [
        await api.get(MEMBERS, headers=h),
        await api.patch(target, json={"role": "member"}, headers=h),
        await api.patch(target, json={"role": "bogus"}, headers=h),  # 403 before 422
        await api.patch(url("not-a-uuid"), json={}, headers=h),
        await api.delete(target, headers=h),
        await api.delete(url("not-a-uuid"), headers=h),
    ]
    for r in calls:
        assert r.status_code == 403, r.text
        assert r.json()["error"] == {
            "code": "forbidden",
            "message": "Only an owner of this home can do this.",
        }
    # nothing changed
    assert (await api.get("/api/v1/me", headers=bearer(owner["access_token"]))).status_code == 200


async def test_write_endpoints_need_auth(api: httpx.AsyncClient) -> None:
    for r in (
        await api.patch(url(uuid.uuid4()), json={"role": "owner"}),
        await api.delete(url(uuid.uuid4())),
    ):
        assert r.status_code == 401


async def test_action_rate_limit_31st_is_429_with_retry_after(api: httpx.AsyncClient) -> None:
    owner, member = await two_people(api)
    h = bearer(owner["access_token"])
    for _ in range(30):
        ok = await api.patch(url(uid(member)), json={"role": "member"}, headers=h)
        assert ok.status_code == 200
    r = await api.patch(url(uid(member)), json={"role": "member"}, headers=h)
    assert r.status_code == 429
    assert r.json()["error"] == {
        "code": "rate_limited",
        "message": "Too many attempts. Try again in a minute.",
    }
    assert int(r.headers["retry-after"]) >= 1
    # reads are not limited, and 429 comes before 422
    assert (await api.get(MEMBERS, headers=h)).status_code == 200
    bad = await api.patch(url(uid(member)), json={"role": "bogus"}, headers=h)
    assert bad.status_code == 429


async def test_member_is_403_not_429(api: httpx.AsyncClient, app_settings: object) -> None:
    owner, member = await two_people(api)
    h = bearer(member["access_token"])
    for _ in range(35):
        r = await api.delete(url(uid(owner)), headers=h)
        assert r.status_code == 403
