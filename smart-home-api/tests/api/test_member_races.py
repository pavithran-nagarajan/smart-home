"""Races on the household lock (ADR 0007): file-based SQLite, concurrent requests."""

import asyncio
import uuid

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import Settings
from app.core.rate_limit import reset_rate_limiters
from app.models import HomeMember, User
from tests.api.conftest import bearer, register_user

ITERATIONS = 20


async def set_roles(engine: AsyncEngine, roles: dict[str, str]) -> None:
    async with async_sessionmaker(engine)() as s:
        for user_id, role in roles.items():
            await s.execute(
                update(HomeMember).where(HomeMember.user_id == uuid.UUID(user_id)).values(role=role)
            )
        await s.commit()


async def owner_ids(engine: AsyncEngine) -> list[str]:
    async with async_sessionmaker(engine)() as s:
        rows = await s.execute(select(HomeMember.user_id).where(HomeMember.role == "owner"))
        return [str(r) for r in rows.scalars()]


def uid(reg: dict[str, object]) -> str:
    return str(reg["user"]["id"])  # type: ignore[index]


async def test_two_owners_stepping_down_together_leave_one_owner(
    api: httpx.AsyncClient, db_engine: AsyncEngine
) -> None:
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    for _ in range(ITERATIONS):
        await set_roles(db_engine, {uid(a): "owner", uid(b): "owner"})
        results = await asyncio.gather(
            api.patch(
                f"/api/v1/members/{uid(a)}",
                json={"role": "member"},
                headers=bearer(a["access_token"]),
            ),
            api.patch(
                f"/api/v1/members/{uid(b)}",
                json={"role": "member"},
                headers=bearer(b["access_token"]),
            ),
        )
        assert sorted(r.status_code for r in results) == [200, 409]
        loser = next(r for r in results if r.status_code == 409)
        assert loser.json()["error"]["code"] == "last_owner"
        assert len(await owner_ids(db_engine)) == 1


async def test_promote_racing_delete_of_same_member_ends_in_a_legal_state(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    a = await register_user(api)
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    await set_roles(db_engine, {uid(b): "owner"})
    for i in range(ITERATIONS):
        m = await register_user(api, name=f"Mia {i}", email=f"mia{i}@example.com")
        promote, delete = await asyncio.gather(
            api.patch(
                f"/api/v1/members/{uid(m)}",
                json={"role": "owner"},
                headers=bearer(a["access_token"]),
            ),
            api.delete(f"/api/v1/members/{uid(m)}", headers=bearer(b["access_token"])),
        )
        async with async_sessionmaker(db_engine)() as s:
            row = (
                await s.execute(
                    select(HomeMember.role).where(HomeMember.user_id == uuid.UUID(uid(m)))
                )
            ).scalar_one_or_none()
            users = (
                await s.execute(
                    select(func.count()).select_from(User).where(User.id == uuid.UUID(uid(m)))
                )
            ).scalar_one()
        if (promote.status_code, delete.status_code) == (200, 403):
            assert delete.json()["error"]["code"] == "cannot_delete_owner"
            assert row == "owner"
            assert users == 1
        else:
            assert (promote.status_code, delete.status_code) == (404, 204)
            assert row is None
            assert users == 0
        if row == "owner":  # keep the next iteration simple: remove the extra owner
            await set_roles(db_engine, {uid(m): "member"})


async def test_stepdown_racing_delete_by_the_other_owner_keeps_an_owner(
    api: httpx.AsyncClient, db_engine: AsyncEngine, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    """Owner A steps down while owner B (the same person on a second phone) deletes a member."""
    a = await register_user(api)
    m = await register_user(api, name="Mia", email="mia@example.com")
    b = await register_user(api, name="Ravi Kumar", email="ravi@example.com")
    for _ in range(ITERATIONS):
        reset_rate_limiters()
        await set_roles(db_engine, {uid(a): "owner", uid(b): "owner", uid(m): "member"})
        step, delete = await asyncio.gather(
            api.patch(
                f"/api/v1/members/{uid(a)}",
                json={"role": "member"},
                headers=bearer(a["access_token"]),
            ),
            api.delete(f"/api/v1/members/{uid(m)}", headers=bearer(a["access_token"])),
        )
        assert step.status_code == 200
        assert delete.status_code in (204, 403)  # 403 forbidden if the step-down came first
        if delete.status_code == 403:
            assert delete.json()["error"]["code"] == "forbidden"
        assert len(await owner_ids(db_engine)) >= 1
        if delete.status_code == 204:
            m = await register_user(api, name="Mia", email="mia@example.com")
