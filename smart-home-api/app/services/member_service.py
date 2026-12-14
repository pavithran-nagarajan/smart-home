"""Household membership rules and the household lock (ADR 0007)."""

import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import HomeMember, ServerSettings, User
from app.schemas.member import MemberAction, MemberOut, MembersOut, Role
from app.services.server_service import ServerSettingsMissingError, to_role


async def lock_household(db: AsyncSession) -> None:
    """Take the household lock. It must be the first write of the transaction.

    Every decision-relevant read (caller role, target row, owner count) must come after it.
    On SQLite this takes the database write lock; on PostgreSQL it locks the one settings row.
    """
    result = await db.execute(
        update(ServerSettings)
        .where(ServerSettings.id == 1)
        .values(members_version=ServerSettings.members_version + 1)
    )
    if result.rowcount == 0:  # type: ignore[attr-defined]
        await db.rollback()
        raise ServerSettingsMissingError(
            "Server settings are missing. Run `alembic upgrade head` on a backed-up database."
        )


async def count_owners(db: AsyncSession) -> int:
    stmt = select(func.count()).select_from(HomeMember).where(HomeMember.role == "owner")
    return int((await db.execute(stmt)).scalar_one())


ALL_ACTIONS: tuple[MemberAction, ...] = ("make_owner", "make_member", "delete")

FORBIDDEN_MESSAGE = "Only an owner of this home can do this."


def forbidden() -> AppError:
    return AppError("forbidden", FORBIDDEN_MESSAGE, 403)


def member_not_found() -> AppError:
    return AppError("member_not_found", "This person is no longer a member of this home.", 404)


def use_delete_my_account() -> AppError:
    return AppError(
        "use_delete_my_account",
        "To delete your own account, use Delete my account on the Account page.",
        403,
    )


def last_owner_step_down() -> AppError:
    return AppError(
        "last_owner",
        "A home needs at least one owner. Make someone else an owner before you step down.",
        409,
    )


def last_owner_delete() -> AppError:
    return AppError(
        "last_owner",
        "A home needs at least one owner. Make someone else an owner before you delete "
        "your account.",
        409,
    )


def check_action(
    caller_id: uuid.UUID,
    caller_role: Role,
    target_id: uuid.UUID,
    target_role: Role,
    action: MemberAction,
    owner_count: int,
) -> AppError | None:
    """The whole permission table (design 002, 5.1). None means the action is allowed.

    `GET /members` offers exactly the actions this allows, and every write calls it again
    under the household lock, so what the app shows and what the server enforces cannot drift.
    """
    if caller_role != "owner":
        return forbidden()
    is_self = caller_id == target_id
    if action == "make_owner":
        return None
    if action == "make_member":
        if is_self:
            return last_owner_step_down() if owner_count < 2 else None
        if target_role == "owner":
            return AppError(
                "cannot_change_owner",
                "You can't change another owner's role. Only they can step down.",
                403,
            )
        return None
    # delete
    if is_self:
        return use_delete_my_account()
    if target_role == "owner":
        return AppError("cannot_delete_owner", "You can't delete another owner's account.", 403)
    return None


def _changes_something(action: MemberAction, target_role: Role) -> bool:
    if action == "make_owner":
        return target_role == "member"
    if action == "make_member":
        return target_role == "owner"
    return True


def allowed_actions(
    caller_id: uuid.UUID,
    caller_role: Role,
    target_id: uuid.UUID,
    target_role: Role,
    owner_count: int,
) -> list[MemberAction]:
    """Actions that are allowed and would change something, for the `actions` list."""
    return [
        a
        for a in ALL_ACTIONS
        if check_action(caller_id, caller_role, target_id, target_role, a, owner_count) is None
        and _changes_something(a, target_role)
    ]


async def list_members(db: AsyncSession, caller_id: uuid.UUID, caller_role: Role) -> MembersOut:
    rows = (
        await db.execute(
            select(User.id, User.name, User.email, HomeMember.role).join(
                HomeMember, HomeMember.user_id == User.id
            )
        )
    ).all()
    owner_count = sum(1 for r in rows if r.role == "owner")
    ordered = sorted(rows, key=lambda r: (r.role != "owner", r.name.casefold(), str(r.id)))
    members = [
        MemberOut(
            user_id=r.id,
            name=r.name,
            email=r.email,
            role=to_role(r.role),
            is_you=r.id == caller_id,
            actions=allowed_actions(caller_id, caller_role, r.id, to_role(r.role), owner_count),
        )
        for r in ordered
    ]
    return MembersOut(members=members, owner_count=owner_count)


def _not_authenticated() -> AppError:
    return AppError(
        "not_authenticated",
        "Please sign in again.",
        401,
        headers={"WWW-Authenticate": "Bearer"},
    )


@dataclass(frozen=True)
class _Target:
    id: uuid.UUID
    name: str
    email: str
    role: Role


@dataclass(frozen=True)
class _Locked:
    caller_role: Role
    target: _Target | None
    owner_count: int


async def _read_under_lock(db: AsyncSession, caller_id: uuid.UUID, target_id: uuid.UUID) -> _Locked:
    """Take the lock, then re-read the caller's role, the target row and the owner count."""
    await lock_household(db)
    caller_role = (
        await db.execute(select(HomeMember.role).where(HomeMember.user_id == caller_id))
    ).scalar_one_or_none()
    if caller_role is None:  # the caller was deleted meanwhile
        await db.rollback()
        raise _not_authenticated()
    row = (
        await db.execute(
            select(User.id, User.name, User.email, HomeMember.role)
            .join(HomeMember, HomeMember.user_id == User.id)
            .where(User.id == target_id)
        )
    ).first()
    target = _Target(row.id, row.name, row.email, to_role(row.role)) if row is not None else None
    return _Locked(to_role(caller_role), target, await count_owners(db))


async def change_role(
    db: AsyncSession, caller_id: uuid.UUID, target_id: uuid.UUID, new_role: Role
) -> MemberOut:
    """Set a person's role under the household lock. Idempotent when nothing would change."""
    state = await _read_under_lock(db, caller_id, target_id)
    if state.caller_role != "owner":
        await db.rollback()
        raise forbidden()
    if state.target is None:
        await db.rollback()
        raise member_not_found()
    action: MemberAction = "make_owner" if new_role == "owner" else "make_member"
    target_role = state.target.role
    error = check_action(
        caller_id, state.caller_role, target_id, target_role, action, state.owner_count
    )
    if error is not None:
        await db.rollback()
        raise error
    owner_count = state.owner_count
    if target_role != new_role:
        await db.execute(
            update(HomeMember).where(HomeMember.user_id == target_id).values(role=new_role)
        )
        owner_count += 1 if new_role == "owner" else -1
    await db.commit()
    caller_role_now: Role = new_role if target_id == caller_id else state.caller_role
    return MemberOut(
        user_id=state.target.id,
        name=state.target.name,
        email=state.target.email,
        role=new_role,
        is_you=target_id == caller_id,
        actions=allowed_actions(caller_id, caller_role_now, target_id, new_role, owner_count),
    )


async def delete_member(db: AsyncSession, caller_id: uuid.UUID, target_id: uuid.UUID) -> None:
    """Delete another person's account. The cascade removes their membership and sessions."""
    if target_id == caller_id:  # checked before the lock; the app never offers it
        raise use_delete_my_account()
    state = await _read_under_lock(db, caller_id, target_id)
    if state.caller_role != "owner":
        await db.rollback()
        raise forbidden()
    if state.target is None:
        await db.rollback()
        raise member_not_found()
    error = check_action(
        caller_id,
        state.caller_role,
        target_id,
        state.target.role,
        "delete",
        state.owner_count,
    )
    if error is not None:
        await db.rollback()
        raise error
    await db.execute(delete(User).where(User.id == target_id))
    await db.commit()


def wrong_password() -> AppError:
    return AppError("wrong_password", "That password is incorrect.", 403)


async def delete_own_account(db: AsyncSession, caller_id: uuid.UUID) -> None:
    """Delete the caller's account (password already verified, before the lock).

    Under the lock the caller's row is re-read: gone means 401, and the last owner gets 409.
    """
    await lock_household(db)
    role = (
        await db.execute(select(HomeMember.role).where(HomeMember.user_id == caller_id))
    ).scalar_one_or_none()
    if role is None:
        await db.rollback()
        raise _not_authenticated()
    if role == "owner" and await count_owners(db) < 2:
        await db.rollback()
        raise last_owner_delete()
    await db.execute(delete(User).where(User.id == caller_id))
    await db.commit()
