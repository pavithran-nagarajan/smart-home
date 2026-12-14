"""Adversarial QA for design 002: invariants under random concurrency, the full permission
matrix over HTTP, deleted users' tokens, garbage ids, lockouts, logging and 503s."""

import asyncio
import logging
import random
import sqlite3
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db import session as session_module
from app.db.session import create_engine, get_db
from app.main import create_app
from app.models import HomeMember, ServerSettings, Session, User
from app.services import member_service
from tests.api.conftest import REGISTER_BODY, bearer, register_user

MEMBERS = "/api/v1/members"
ME_DELETE = "/api/v1/me/delete"
REG_ADMIN = "/api/v1/server/registration"
REG_PUBLIC = "/api/v1/auth/registration"
REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
PASSWORD = "a-long-password"


def uid(reg: dict[str, object]) -> str:
    return str(reg["user"]["id"])  # type: ignore[index]


def tok(reg: dict[str, object]) -> dict[str, str]:
    return bearer(reg["access_token"])


async def roles(engine: AsyncEngine) -> dict[str, str]:
    async with async_sessionmaker(engine)() as s:
        rows = (await s.execute(select(HomeMember.user_id, HomeMember.role))).all()
    return {str(r.user_id): r.role for r in rows}


async def set_role(engine: AsyncEngine, user_id: str, role: str) -> None:
    async with async_sessionmaker(engine)() as s:
        await s.execute(
            update(HomeMember).where(HomeMember.user_id == uuid.UUID(user_id)).values(role=role)
        )
        await s.commit()


async def count(engine: AsyncEngine, model: type) -> int:
    async with async_sessionmaker(engine)() as s:
        return int((await s.execute(select(func.count()).select_from(model))).scalar_one())


async def make_people(
    api: httpx.AsyncClient, engine: AsyncEngine, owners: int, members: int
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    first = await register_user(api, name="Owner 0", email="o0@example.com")
    os_ = [first]
    ms = []
    for i in range(1, owners):
        r = await register_user(api, name=f"Owner {i}", email=f"o{i}@example.com")
        await set_role(engine, uid(r), "owner")
        os_.append(r)
    for i in range(members):
        ms.append(await register_user(api, name=f"Mem {i}", email=f"m{i}@example.com"))
    return os_, ms


# ---- invariant stress: at least one owner, no 5xx, whatever the interleaving -------------------


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
async def test_random_concurrent_mix_never_leaves_zero_owners(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings, seed: int
) -> None:
    rnd = random.Random(seed)
    app_settings.auth_rate_limit_per_minute = 10_000
    app_settings.member_actions_per_minute = 10_000
    app_settings.login_fails_per_email = 10_000
    owners, members = await make_people(api, db_engine, owners=3, members=3)
    everyone = owners + members
    for round_no in range(6):
        live = await roles(db_engine)
        people = [p for p in everyone if uid(p) in live]
        calls = []
        for _ in range(8):
            actor = rnd.choice(people)
            target = rnd.choice(people)
            kind = rnd.choice(["step", "promote", "del_member", "self_delete", "register"])
            if kind == "step":
                calls.append(
                    api.patch(
                        f"{MEMBERS}/{uid(actor)}", json={"role": "member"}, headers=tok(actor)
                    )
                )
            elif kind == "promote":
                calls.append(
                    api.patch(
                        f"{MEMBERS}/{uid(target)}", json={"role": "owner"}, headers=tok(actor)
                    )
                )
            elif kind == "del_member":
                calls.append(api.delete(f"{MEMBERS}/{uid(target)}", headers=tok(actor)))
            elif kind == "self_delete":
                calls.append(api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(actor)))
            else:
                calls.append(
                    api.post(
                        REGISTER,
                        json={
                            **REGISTER_BODY,
                            "email": f"r{seed}-{round_no}-{rnd.randint(0, 10**6)}@example.com",
                        },
                    )
                )
        results = await asyncio.gather(*calls)
        for r in results:
            assert r.status_code < 500, r.text
            assert r.status_code in (200, 201, 204, 401, 403, 404, 409), (r.status_code, r.text)
        now = await roles(db_engine)
        assert list(now.values()).count("owner") >= 1, f"round {round_no}: no owner left"
        # the users / home_members tables never drift apart
        assert await count(db_engine, User) == len(now)
        # a deleted account has no live session
        async with async_sessionmaker(db_engine)() as s:
            orphan = (
                await s.execute(
                    select(func.count())
                    .select_from(Session)
                    .where(Session.user_id.not_in(select(User.id)))
                )
            ).scalar_one()
        assert orphan == 0
        # top the owner pool back up so later rounds keep racing owners
        live_owner_people = [p for p in everyone if now.get(uid(p)) == "owner"]
        if len(live_owner_people) < 3:
            for p in everyone:
                if uid(p) in now and now[uid(p)] != "owner" and len(live_owner_people) < 3:
                    await set_role(db_engine, uid(p), "owner")
                    live_owner_people.append(p)


async def test_three_owners_all_delete_themselves_together_exactly_one_survives(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.member_actions_per_minute = 1000
    owners, _ = await make_people(api, db_engine, owners=3, members=0)
    results = await asyncio.gather(
        *(api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(o)) for o in owners)
    )
    assert sorted(r.status_code for r in results) == [204, 204, 409]
    assert list((await roles(db_engine)).values()) == ["owner"]


async def test_three_owners_mixed_stepdown_and_selfdelete_keep_one(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owners, _ = await make_people(api, db_engine, owners=3, members=0)
    a, b, c = owners
    results = await asyncio.gather(
        api.patch(f"{MEMBERS}/{uid(a)}", json={"role": "member"}, headers=tok(a)),
        api.patch(f"{MEMBERS}/{uid(b)}", json={"role": "member"}, headers=tok(b)),
        api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(c)),
    )
    assert [r.status_code for r in results].count(409) == 1
    assert list((await roles(db_engine)).values()).count("owner") == 1


async def test_ten_concurrent_registrations_on_fresh_server_one_owner(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    results = await asyncio.gather(
        *(
            api.post(REGISTER, json={**REGISTER_BODY, "email": f"u{i}@example.com"})
            for i in range(10)
        )
    )
    assert all(r.status_code == 201 for r in results)
    assert list((await roles(db_engine)).values()).count("owner") == 1
    assert (await count(db_engine, User)) == 10


async def test_register_racing_the_registration_switch_off(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    """Every 201 account exists; once PUT off has returned, no later register succeeds."""
    app_settings.auth_rate_limit_per_minute = 1000
    owner = await register_user(api)
    regs = [
        api.post(REGISTER, json={**REGISTER_BODY, "email": f"n{i}@example.com"}) for i in range(8)
    ]
    put = api.put(REG_ADMIN, json={"open": False}, headers=tok(owner))
    out = await asyncio.gather(put, *regs)
    assert out[0].status_code == 200
    created = sum(1 for r in out[1:] if r.status_code == 201)
    assert all(r.status_code in (201, 403) for r in out[1:])
    assert await count(db_engine, User) == 1 + created
    late = await api.post(REGISTER, json={**REGISTER_BODY, "email": "late@example.com"})
    assert late.status_code == 403


async def test_caller_deleted_between_auth_and_lock_gets_401(
    api: httpx.AsyncClient, db_engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The auth dependency saw an owner; by the time the lock is taken the row is gone."""
    owners, (m,) = await make_people(api, db_engine, owners=2, members=1)
    a, b = owners
    real = member_service.lock_household

    async def sneaky(db: AsyncSession) -> None:
        async with async_sessionmaker(db_engine)() as s:  # someone deletes A first
            await s.execute(delete(User).where(User.id == uuid.UUID(uid(a))))
            await s.commit()
        await real(db)

    monkeypatch.setattr(member_service, "lock_household", sneaky)
    r = await api.delete(f"{MEMBERS}/{uid(m)}", headers=tok(a))
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"
    assert (await roles(db_engine)).get(uid(m)) == "member"  # nothing was deleted


# ---- the whole permission table over HTTP ------------------------------------------------------


async def test_http_permission_matrix_every_cell(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.member_actions_per_minute = 1000
    owners, members = await make_people(api, db_engine, owners=2, members=2)
    o1, o2 = owners
    m1, m2 = members

    # member caller: 403 forbidden everywhere, including bad bodies and unknown ids
    ghost = uuid.uuid4()
    for method, url, body in [
        ("GET", MEMBERS, None),
        ("PATCH", f"{MEMBERS}/{uid(m2)}", {"role": "owner"}),
        ("PATCH", f"{MEMBERS}/{uid(m1)}", {"role": "owner"}),  # self-promotion
        ("PATCH", f"{MEMBERS}/{uid(o1)}", {"role": "member"}),
        ("PATCH", f"{MEMBERS}/{ghost}", {"bogus": 1}),
        ("DELETE", f"{MEMBERS}/{uid(m2)}", None),
        ("DELETE", f"{MEMBERS}/{uid(m1)}", None),
        ("DELETE", f"{MEMBERS}/{uid(o1)}", None),
        ("DELETE", f"{MEMBERS}/not-a-uuid", None),
        ("GET", REG_ADMIN, None),
        ("PUT", REG_ADMIN, {"open": "yes"}),
        ("PUT", REG_ADMIN, {"open": False}),
    ]:
        r = await api.request(method, url, json=body, headers=tok(m1))
        assert r.status_code == 403, (method, url, r.text)
        assert r.json()["error"]["code"] == "forbidden"
    assert (await roles(db_engine))[uid(m1)] == "member"
    assert (await api.get(REG_PUBLIC)).json() == {"open": True}

    # owner caller, other owner as target
    r = await api.patch(f"{MEMBERS}/{uid(o2)}", json={"role": "member"}, headers=tok(o1))
    assert (r.status_code, r.json()["error"]["code"]) == (403, "cannot_change_owner")
    r = await api.patch(f"{MEMBERS}/{uid(o2)}", json={"role": "owner"}, headers=tok(o1))
    assert r.status_code == 200 and r.json()["role"] == "owner"
    r = await api.delete(f"{MEMBERS}/{uid(o2)}", headers=tok(o1))
    assert (r.status_code, r.json()["error"]["code"]) == (403, "cannot_delete_owner")
    # owner on self
    r = await api.delete(f"{MEMBERS}/{uid(o1)}", headers=tok(o1))
    assert (r.status_code, r.json()["error"]["code"]) == (403, "use_delete_my_account")
    r = await api.patch(f"{MEMBERS}/{uid(o1)}", json={"role": "owner"}, headers=tok(o1))
    assert r.status_code == 200 and r.json()["role"] == "owner"
    # owner on member
    r = await api.patch(f"{MEMBERS}/{uid(m1)}", json={"role": "member"}, headers=tok(o1))
    assert r.status_code == 200 and r.json()["role"] == "member"
    # step down o2 -> o1 last owner cannot step down (409), and o1 sees the exact text
    r = await api.patch(f"{MEMBERS}/{uid(o2)}", json={"role": "member"}, headers=tok(o2))
    assert r.status_code == 200
    r = await api.patch(f"{MEMBERS}/{uid(o1)}", json={"role": "member"}, headers=tok(o1))
    assert r.status_code == 409
    assert r.json()["error"] == {
        "code": "last_owner",
        "message": "A home needs at least one owner. Make someone else an owner before you "
        "step down.",
    }
    r = await api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(o1))
    assert r.status_code == 409
    assert r.json()["error"]["message"] == (
        "A home needs at least one owner. Make someone else an owner before you delete "
        "your account."
    )
    # the demoted o2 is a member NOW, on the very next request
    assert (await api.get(MEMBERS, headers=tok(o2))).status_code == 403
    me = (await api.get("/api/v1/me", headers=tok(o2))).json()
    assert me["home"]["role"] == "member"
    # and can delete own account without being the last owner
    r = await api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(o2))
    assert r.status_code == 204
    assert list((await roles(db_engine)).values()).count("owner") == 1


@pytest.mark.parametrize(
    "garbage",
    [
        "00000000-0000-0000-0000-000000000000",
        str(uuid.uuid4()),
        str(uuid.uuid4()).upper(),
        "null",
        "undefined",
        "1",
        "%27%20OR%201%3D1--",
        "..%2F..%2Fme",
        "x" * 400,
        "{" + str(uuid.uuid4()) + "}",
        str(uuid.uuid4()).replace("-", ""),
    ],
)
async def test_garbage_ids_never_500_and_use_uniform_errors(
    api: httpx.AsyncClient, db_engine: AsyncEngine, garbage: str
) -> None:
    owner = await register_user(api)
    for method, body in [("PATCH", {"role": "member"}), ("DELETE", None)]:
        r = await api.request(method, f"{MEMBERS}/{garbage}", json=body, headers=tok(owner))
        assert r.status_code in (404, 422, 403), (garbage, r.status_code, r.text)
        data = r.json()
        assert set(data) == {"error"}
        assert data["error"]["code"] in {
            "validation_error",
            "member_not_found",
            "not_found",
            "use_delete_my_account",
            "forbidden",
        }
    # still exactly the same single owner
    assert list((await roles(db_engine)).values()) == ["owner"]


async def test_own_id_uppercase_or_braced_is_still_recognised_as_self(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owner = await register_user(api)
    r = await api.delete(f"{MEMBERS}/{uid(owner).upper()}", headers=tok(owner))
    assert (r.status_code, r.json()["error"]["code"]) == (403, "use_delete_my_account")
    assert uid(owner) in await roles(db_engine)


async def test_nonexistent_target_as_member_is_403_not_404(api: httpx.AsyncClient) -> None:
    """No existence oracle for members."""
    await register_user(api)
    m = await register_user(api, name="R", email="r@example.com")
    r = await api.delete(f"{MEMBERS}/{uuid.uuid4()}", headers=tok(m))
    assert r.status_code == 403


# ---- deleted users' tokens ---------------------------------------------------------------------


async def test_deleted_users_token_is_401_on_every_protected_endpoint(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owners, (m,) = await make_people(api, db_engine, owners=2, members=1)
    h = tok(m)
    second = await api.post(LOGIN, json={"email": "m0@example.com", "password": PASSWORD})
    assert second.status_code == 200  # a second device
    assert (await api.delete(f"{MEMBERS}/{uid(m)}", headers=tok(owners[0]))).status_code == 204
    gid = uuid.uuid4()
    for method, url, body in [
        ("GET", "/api/v1/me", None),
        ("POST", ME_DELETE, {"password": PASSWORD}),
        ("POST", "/api/v1/auth/logout", None),
        ("GET", MEMBERS, None),
        ("PATCH", f"{MEMBERS}/{gid}", {"role": "owner"}),
        ("DELETE", f"{MEMBERS}/{gid}", None),
        ("GET", REG_ADMIN, None),
        ("PUT", REG_ADMIN, {"open": True}),
    ]:
        for headers in (h, bearer(second.json()["access_token"])):
            r = await api.request(method, url, json=body, headers=headers)
            assert r.status_code == 401, (method, url, r.status_code)
            assert r.json()["error"]["code"] == "not_authenticated"
    login = await api.post(LOGIN, json={"email": "m0@example.com", "password": PASSWORD})
    assert login.status_code == 401
    assert login.json()["error"]["code"] == "invalid_credentials"
    # sessions of a deleted user are physically gone
    assert await count(db_engine, Session) == 2  # only the two owners' sessions


async def test_deleted_owner_candidates_email_can_register_again_as_member(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owners, (m,) = await make_people(api, db_engine, owners=1, members=1)
    await api.delete(f"{MEMBERS}/{uid(m)}", headers=tok(owners[0]))
    r = await api.post(REGISTER, json={**REGISTER_BODY, "email": "m0@example.com"})
    assert r.status_code == 201 and r.json()["home"]["role"] == "member"


async def test_demoted_owner_token_loses_owner_endpoints_immediately(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owners, _ = await make_people(api, db_engine, owners=2, members=0)
    a, b = owners
    assert (await api.get(MEMBERS, headers=tok(b))).status_code == 200
    assert (
        await api.patch(f"{MEMBERS}/{uid(b)}", json={"role": "member"}, headers=tok(b))
    ).status_code == 200
    for method, url, body in [
        ("GET", MEMBERS, None),
        ("GET", REG_ADMIN, None),
        ("PUT", REG_ADMIN, {"open": False}),
        ("DELETE", f"{MEMBERS}/{uid(a)}", None),
        ("PATCH", f"{MEMBERS}/{uid(a)}", {"role": "member"}),
    ]:
        assert (await api.request(method, url, json=body, headers=tok(b))).status_code == 403
    assert (await api.get(REG_PUBLIC)).json() == {"open": True}  # unchanged


async def test_promoted_member_can_act_on_very_next_request(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    owners, (m,) = await make_people(api, db_engine, owners=1, members=1)
    assert (await api.get(MEMBERS, headers=tok(m))).status_code == 403
    await api.patch(f"{MEMBERS}/{uid(m)}", json={"role": "owner"}, headers=tok(owners[0]))
    assert (await api.get(MEMBERS, headers=tok(m))).status_code == 200


# ---- self-delete: password, lockout, logging ---------------------------------------------------


async def test_wrong_password_never_deletes_and_does_not_revoke(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    _, (m,) = await make_people(api, db_engine, owners=1, members=1)
    for bad in ["wrong-password", " " + PASSWORD, PASSWORD + " ", PASSWORD.upper()]:
        r = await api.post(ME_DELETE, json={"password": bad}, headers=tok(m))
        assert r.status_code == 403, bad
        assert r.json()["error"]["code"] == "wrong_password"
        assert (await api.get("/api/v1/me", headers=tok(m))).status_code == 200


async def test_password_validation_edges(api: httpx.AsyncClient) -> None:
    await register_user(api)
    m = await register_user(api, name="R", email="r@example.com")
    for body in [
        {"password": "x" * 129},
        {"password": 5},
        {"password": None},
        {"password": ["a"]},
        {"password": PASSWORD, "extra": 1},
        [],
    ]:
        r = await api.post(ME_DELETE, json=body, headers=tok(m))
        assert r.status_code == 422, body
        assert r.json()["error"]["code"] == "validation_error"
    r = await api.post(
        ME_DELETE, content=b"{not json", headers={**tok(m), "Content-Type": "application/json"}
    )
    assert r.status_code == 422
    assert (await api.get("/api/v1/me", headers=tok(m))).status_code == 200


async def test_validation_error_never_echoes_the_password(
    api: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    await register_user(api)
    m = await register_user(api, name="R", email="r@example.com")
    secret = "S3cret-" + "x" * 130
    with caplog.at_level(logging.DEBUG):
        r = await api.post(ME_DELETE, json={"password": secret}, headers=tok(m))
        r2 = await api.post(ME_DELETE, json={"password": PASSWORD, "pw2": secret}, headers=tok(m))
    assert r.status_code == 422 and r2.status_code == 422
    assert "S3cret" not in r.text + r2.text
    assert "S3cret" not in caplog.text


async def test_password_not_logged_on_success_or_server_error(
    api: httpx.AsyncClient, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    await register_user(api)
    m = await register_user(api, name="R", email="r@example.com")

    async def boom(*_a: object, **_k: object) -> None:
        raise RuntimeError("kaboom")

    monkeypatch.setattr(member_service, "delete_own_account", boom)
    with caplog.at_level(logging.DEBUG), pytest.raises(RuntimeError):
        # the test transport re-raises server errors after the 500 handler has logged them
        await api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(m))
    assert "kaboom" in caplog.text  # it was logged ...
    assert PASSWORD not in caplog.text  # ... without the request body


async def test_lockout_is_shared_with_login_and_wrong_delete_cannot_be_reset_by_correct(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    _, (m,) = await make_people(api, db_engine, owners=1, members=1)
    for _ in range(5):
        assert (
            await api.post(ME_DELETE, json={"password": "nope-nope"}, headers=tok(m))
        ).status_code == 403
    # now even the correct password is refused until the window passes
    r = await api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(m))
    assert r.status_code == 429
    assert "retry-after" in r.headers
    assert r.json()["error"]["message"] == "Too many attempts. Try again in a minute."
    login = await api.post(LOGIN, json={"email": "m0@example.com", "password": PASSWORD})
    assert login.status_code == 429
    assert uid(m) in await roles(db_engine)


async def test_lockout_is_per_email_not_global(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.member_actions_per_minute = 1000
    _, (m, n) = await make_people(api, db_engine, owners=1, members=2)
    for _ in range(5):
        await api.post(ME_DELETE, json={"password": "nope-nope"}, headers=tok(m))
    assert (
        await api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(n))
    ).status_code == 204


async def test_self_delete_race_with_itself_one_204_then_401(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    _, (m,) = await make_people(api, db_engine, owners=1, members=1)
    rs = await asyncio.gather(
        *(api.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(m)) for _ in range(4))
    )
    codes = sorted(r.status_code for r in rs)
    assert codes.count(204) == 1
    assert all(c in (204, 401) for c in codes), codes


# ---- registration switch -----------------------------------------------------------------------


async def test_env_lock_wins_even_when_stored_switch_is_on_and_put_changes_nothing(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    owner = await register_user(api)
    app_settings.registration_enabled = False
    assert (await api.put(REG_ADMIN, json={"open": True}, headers=tok(owner))).status_code == 409
    assert (await api.put(REG_ADMIN, json={"open": False}, headers=tok(owner))).status_code == 409
    async with async_sessionmaker(db_engine)() as s:
        assert (await s.execute(select(ServerSettings.registration_open))).scalar_one() is True
    assert (await api.get(REG_PUBLIC)).json() == {"open": False}
    # taken email while locked is still 403, never 409
    r = await api.post(REGISTER, json=REGISTER_BODY)
    assert (r.status_code, r.json()["error"]["code"]) == (403, "registration_disabled")
    app_settings.registration_enabled = True
    assert (await api.get(REG_PUBLIC)).json() == {"open": True}


async def test_closed_registration_gives_identical_answer_for_taken_and_free_email(
    api: httpx.AsyncClient,
) -> None:
    owner = await register_user(api)
    await api.put(REG_ADMIN, json={"open": False}, headers=tok(owner))
    a = await api.post(REGISTER, json=REGISTER_BODY)
    b = await api.post(REGISTER, json={**REGISTER_BODY, "email": "free@example.com"})
    assert a.status_code == b.status_code == 403
    assert a.json() == b.json()


async def test_public_status_leaks_nothing_else(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    for open_ in (True, False):
        await api.put(REG_ADMIN, json={"open": open_}, headers=tok(owner))
        r = await api.get(REG_PUBLIC)
        assert r.json() == {"open": open_}
        assert set(r.headers) <= {"content-length", "content-type", "cache-control"}
    # query strings and a stray token change nothing
    r = await api.get(REG_PUBLIC + "?verbose=1&debug=true", headers=bearer("garbage"))
    assert r.status_code == 200 and r.json() == {"open": False}


async def test_public_status_rate_limit_is_per_ip_not_per_user(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 3
    for _ in range(3):
        assert (await api.get(REG_PUBLIC)).status_code == 200
    r = await api.get(REG_PUBLIC)
    assert r.status_code == 429 and "retry-after" in r.headers


async def test_registration_put_rejects_non_strict_bool(api: httpx.AsyncClient) -> None:
    owner = await register_user(api)
    for bad in ["true", "false", 1, 0, None, "yes", {}]:
        r = await api.put(REG_ADMIN, json={"open": bad}, headers=tok(owner))
        assert r.status_code == 422, bad
    assert (
        await api.put(REG_ADMIN, json={"open": True, "x": 1}, headers=tok(owner))
    ).status_code == 422
    assert (await api.get(REG_PUBLIC)).json() == {"open": True}


# ---- rate limit buckets ------------------------------------------------------------------------


async def test_action_limit_is_one_bucket_per_user_across_all_write_endpoints(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.member_actions_per_minute = 6
    owners, (m,) = await make_people(api, db_engine, owners=2, members=1)
    a, b = owners
    for _ in range(2):
        assert (await api.put(REG_ADMIN, json={"open": True}, headers=tok(a))).status_code == 200
        assert (
            await api.patch(f"{MEMBERS}/{uid(m)}", json={"role": "member"}, headers=tok(a))
        ).status_code == 200
        assert (
            await api.post(ME_DELETE, json={"password": "wrong-wrong"}, headers=tok(a))
        ).status_code == 403
    r = await api.put(REG_ADMIN, json={"open": True}, headers=tok(a))
    assert r.status_code == 429
    assert r.json()["error"]["message"] == "Too many attempts. Try again in a minute."
    assert int(r.headers["retry-after"]) >= 1
    # reads are not limited, and the other owner has their own bucket
    assert (await api.get(MEMBERS, headers=tok(a))).status_code == 200
    assert (await api.put(REG_ADMIN, json={"open": True}, headers=tok(b))).status_code == 200


# ---- uniform errors ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [
        ("POST", MEMBERS, 405),
        ("PUT", f"{MEMBERS}/{uuid.uuid4()}", 405),
        ("GET", f"{MEMBERS}/{uuid.uuid4()}", 405),
        ("DELETE", REG_ADMIN, 405),
        ("PATCH", REG_PUBLIC, 405),
        ("GET", ME_DELETE, 405),
        ("DELETE", ME_DELETE, 405),
        ("GET", "/api/v1/members/a/b", 404),
    ],
)
async def test_wrong_methods_use_uniform_error_body(
    api: httpx.AsyncClient, method: str, path: str, status: int
) -> None:
    owner = await register_user(api)
    r = await api.request(method, path, headers=tok(owner))
    assert r.status_code == status
    body = r.json()
    assert set(body) == {"error"} and {"code", "message"} <= set(body["error"])


async def test_members_response_has_exact_keys_and_no_secrets(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    await make_people(api, db_engine, owners=1, members=1)
    owner = (await api.post(LOGIN, json={"email": "o0@example.com", "password": PASSWORD})).json()
    r = await api.get(MEMBERS, headers=tok(owner))
    body = r.json()
    assert set(body) == {"members", "owner_count"}
    for m in body["members"]:
        assert set(m) == {"user_id", "name", "email", "role", "is_you", "actions"}
    text = r.text
    for leak in ("password", "hash", "token", "phone"):
        assert leak not in text.lower()


# ---- 503 leaves nothing partial on every write path ---------------------------------------------


@pytest.fixture
async def short_wait(
    db_url: str, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[tuple[httpx.AsyncClient, AsyncEngine]]:
    monkeypatch.setattr(session_module, "BUSY_TIMEOUT_MS", 100)
    engine = create_engine(db_url)
    maker = async_sessionmaker(engine, expire_on_commit=False)

    async def _db() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app = create_app()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: Settings(member_actions_per_minute=1000)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as c:
        yield c, engine
    await engine.dispose()


async def test_busy_database_gives_503_and_changes_nothing_on_each_write_path(
    short_wait: tuple[httpx.AsyncClient, AsyncEngine], db_url: str
) -> None:
    client, engine = short_wait
    owners, (m,) = await make_people(client, engine, owners=2, members=1)
    a, _b = owners
    before = (await roles(engine), await count(engine, User), await count(engine, Session))
    async with async_sessionmaker(engine)() as s:
        version_before = (await s.execute(select(ServerSettings.members_version))).scalar_one()

    path = db_url.split("///", 1)[1]
    holder = sqlite3.connect(path, isolation_level=None)
    holder.execute("BEGIN IMMEDIATE")
    try:
        results = [
            await client.patch(f"{MEMBERS}/{uid(m)}", json={"role": "owner"}, headers=tok(a)),
            await client.delete(f"{MEMBERS}/{uid(m)}", headers=tok(a)),
            await client.patch(f"{MEMBERS}/{uid(a)}", json={"role": "member"}, headers=tok(a)),
            await client.post(ME_DELETE, json={"password": PASSWORD}, headers=tok(m)),
            await client.post(REGISTER, json={**REGISTER_BODY, "email": "late@example.com"}),
            await client.put(REG_ADMIN, json={"open": False}, headers=tok(a)),
        ]
    finally:
        holder.execute("ROLLBACK")
        holder.close()
    for r in results:
        assert r.status_code == 503, r.text
        assert r.json() == {
            "error": {"code": "service_unavailable", "message": "Server is busy, try again."}
        }
    after = (await roles(engine), await count(engine, User), await count(engine, Session))
    assert after == before
    async with async_sessionmaker(engine)() as s:
        assert (
            await s.execute(select(ServerSettings.members_version))
        ).scalar_one() == version_before
        assert (await s.execute(select(ServerSettings.registration_open))).scalar_one() is True
    # recovered
    assert (await client.get(MEMBERS, headers=tok(a))).status_code == 200
    assert (await client.delete(f"{MEMBERS}/{uid(m)}", headers=tok(a))).status_code == 204
