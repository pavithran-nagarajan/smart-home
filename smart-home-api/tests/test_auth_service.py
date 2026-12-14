import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import hash_token, verify_password
from app.models import HomeMember, ServerSettings, Session, User
from app.schemas.auth import RegisterIn
from app.services.auth_service import default_home_name, register

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)


def make_in(**overrides: object) -> RegisterIn:
    data: dict[str, object] = {
        "name": "Priya Sharma",
        "email": "priya@example.com",
        "password": "a-long-password",
    }
    data.update(overrides)
    return RegisterIn.model_validate(data)


async def count(db: AsyncSession, model: type) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


# ---- schema validation ----


def test_register_in_normalises() -> None:
    m = make_in(name="  Priya  ", email="  Priya@Example.COM ", phone="")
    assert m.name == "Priya"
    assert m.email == "priya@example.com"
    assert m.phone is None


@pytest.mark.parametrize("phone", ["+919876543210", "+6581234567", "  +6581234567  "])
def test_phone_valid(phone: str) -> None:
    assert make_in(phone=phone).phone == phone.strip()


@pytest.mark.parametrize(
    "phone",
    [
        "9876543210",
        "+0123456789",
        "+12345678",
        "+123456789012345",
        "+91 98765",
        "+91987654321",
        "+65812345",
        "abc",
    ],
)
def test_phone_invalid(phone: str) -> None:
    with pytest.raises(ValidationError):
        make_in(phone=phone)


def test_phone_whitespace_only_is_null() -> None:
    assert make_in(phone="   ").phone is None


@pytest.mark.parametrize("name", ["", "   ", "x" * 101])
def test_name_invalid(name: str) -> None:
    with pytest.raises(ValidationError):
        make_in(name=name)


def test_name_100_ok() -> None:
    assert len(make_in(name="x" * 100).name) == 100


@pytest.mark.parametrize("password", ["short", "x" * 129])
def test_password_length(password: str) -> None:
    with pytest.raises(ValidationError):
        make_in(password=password)


def test_password_length_bounds_ok() -> None:
    make_in(password="x" * 8)
    make_in(password="x" * 128)


def test_password_not_email_case_insensitive() -> None:
    with pytest.raises(ValidationError) as exc:
        make_in(email="priya.sharma@example.com", password="Priya.Sharma@Example.com")
    assert exc.value.errors()[0]["loc"] == ("password",)


def test_email_invalid_and_too_long() -> None:
    with pytest.raises(ValidationError):
        make_in(email="not-an-email")
    with pytest.raises(ValidationError):
        make_in(email="a" * 250 + "@example.com")


def test_extra_fields_forbidden() -> None:
    with pytest.raises(ValidationError):
        make_in(confirm_password="a-long-password")


# ---- home name ----


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Priya Sharma", "Priya's Home"),
        ("  Priya  ", "Priya's Home"),
        ("Priya", "Priya's Home"),
        ("Mary Jane Watson", "Mary's Home"),
        ("x" * 100, ("x" * 100 + "'s Home")[:100]),
    ],
)
def test_default_home_name(name: str, expected: str) -> None:
    assert default_home_name(name) == expected
    assert len(default_home_name(name)) <= 100


# ---- register() ----


async def test_register_creates_everything(db: AsyncSession) -> None:
    result = await register(db, make_in(phone="+919876543210"), Settings(), NOW, "UA/1")

    assert result.role == "owner"
    assert result.server.home_name == "Priya's Home"
    user = (await db.execute(select(User))).scalar_one()
    assert user.email == "priya@example.com"
    assert user.phone == "+919876543210"
    assert user.password_hash != "a-long-password"
    assert verify_password("a-long-password", user.password_hash)[0] is True
    member = (await db.execute(select(HomeMember))).scalar_one()
    assert (member.user_id, member.role) == (user.id, "owner")
    session = (await db.execute(select(Session))).scalar_one()
    assert session.user_id == user.id
    assert session.token_hash == hash_token(result.token)
    assert result.token not in session.token_hash
    assert session.user_agent == "UA/1"
    assert session.created_at == NOW
    assert session.expires_at == NOW + timedelta(days=30)
    out = result.to_out()
    assert out.access_token == result.token
    assert out.token_type == "bearer"
    assert out.home.role == "owner"


async def test_register_truncates_user_agent(db: AsyncSession) -> None:
    await register(db, make_in(), Settings(), NOW, "u" * 500)
    session = (await db.execute(select(Session))).scalar_one()
    assert session.user_agent is not None
    assert len(session.user_agent) == 255


async def test_duplicate_email_raises_and_rolls_back(db: AsyncSession) -> None:
    await register(db, make_in(), Settings(), NOW)
    with pytest.raises(AppError) as exc:
        await register(db, make_in(name="Other", email="PRIYA@example.com"), Settings(), NOW)
    assert exc.value.code == "email_taken"
    assert exc.value.status == 409
    assert exc.value.message == "An account with this email already exists."
    assert await count(db, User) == 1
    assert await count(db, ServerSettings) == 1
    assert await count(db, HomeMember) == 1
    assert await count(db, Session) == 1


async def test_concurrent_duplicate_one_wins(db_engine: AsyncEngine) -> None:
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def attempt() -> object:
        async with maker() as s:
            try:
                return await register(s, make_in(), Settings(), NOW)
            except AppError as e:
                return e

    results = await asyncio.gather(attempt(), attempt())
    errors = [r for r in results if isinstance(r, AppError)]
    assert len(errors) == 1
    assert errors[0].code == "email_taken"


async def test_registration_disabled(db: AsyncSession) -> None:
    with pytest.raises(AppError) as exc:
        await register(db, make_in(), Settings(registration_enabled=False), NOW)
    assert exc.value.code == "registration_disabled"
    assert exc.value.status == 403
    assert await count(db, User) == 0


async def test_registration_refused_when_stored_switch_is_off(db: AsyncSession) -> None:
    await db.execute(update(ServerSettings).values(registration_open=False))
    await db.commit()
    with pytest.raises(AppError) as exc:
        await register(db, make_in(), Settings(), NOW)
    assert (exc.value.code, exc.value.status) == ("registration_disabled", 403)
    assert exc.value.message == "Registration is closed on this server."
    assert await count(db, User) == 0


async def test_registration_refused_before_email_lookup_when_switch_off(db: AsyncSession) -> None:
    await register(db, make_in(), Settings(), NOW)
    await db.execute(update(ServerSettings).values(registration_open=False))
    await db.commit()
    with pytest.raises(AppError) as exc:
        await register(db, make_in(), Settings(), NOW)  # same email: still 403, never 409
    assert exc.value.code == "registration_disabled"


async def test_registration_allowed_when_env_and_switch_are_on(db: AsyncSession) -> None:
    await db.execute(update(ServerSettings).values(registration_open=True))
    result = await register(db, make_in(), Settings(registration_enabled=True), NOW)
    assert result.role == "owner"


async def test_registration_bumps_members_version(db: AsyncSession) -> None:
    await register(db, make_in(), Settings(), NOW)
    version = (await db.execute(select(ServerSettings.members_version))).scalar_one()
    assert version == 1


async def test_second_user_is_member_and_name_kept(db: AsyncSession) -> None:
    first = await register(db, make_in(), Settings(), NOW)
    second = await register(
        db, make_in(name="Ravi Kumar", email="ravi@example.com"), Settings(), NOW
    )
    assert (first.role, second.role) == ("owner", "member")
    assert second.server.home_name == "Priya's Home"
    assert second.server.server_id == first.server.server_id
    assert second.to_out().home.role == "member"


async def test_owner_deleted_next_registration_becomes_owner(db: AsyncSession) -> None:
    await register(db, make_in(), Settings(), NOW)
    await db.execute(delete(HomeMember))
    await db.commit()
    again = await register(db, make_in(name="Ravi", email="ravi@example.com"), Settings(), NOW)
    assert again.role == "owner"
    # the home name was already claimed, so it is not changed
    assert again.server.home_name == "Priya's Home"


async def test_concurrent_first_registrations_one_owner(db_engine: AsyncEngine) -> None:
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def attempt(n: int) -> str:
        async with maker() as s:
            r = await register(s, make_in(name=f"U{n}", email=f"u{n}@example.com"), Settings(), NOW)
            return r.role

    roles = await asyncio.gather(*(attempt(i) for i in range(4)))
    assert sorted(roles) == ["member", "member", "member", "owner"]
