"""Every cell of the authorization table (design 002, 5.1) through check_action."""

import uuid

import pytest

from app.core.errors import AppError
from app.schemas.member import MemberAction, Role
from app.services.member_service import allowed_actions, check_action

C = uuid.UUID(int=1)
T = uuid.UUID(int=2)


def code(
    caller_role: Role, target: uuid.UUID, target_role: Role, action: MemberAction, n: int
) -> str | None:
    err = check_action(C, caller_role, target, target_role, action, n)
    assert err is None or isinstance(err, AppError)
    return None if err is None else err.code


@pytest.mark.parametrize("action", ["make_owner", "make_member", "delete"])
@pytest.mark.parametrize("target_role", ["owner", "member"])
@pytest.mark.parametrize("target", [C, T])
def test_member_caller_gets_forbidden_for_every_action(
    action: MemberAction, target_role: Role, target: uuid.UUID
) -> None:
    err = check_action(C, "member", target, target_role, action, 1)
    assert err is not None
    assert (err.status, err.code) == (403, "forbidden")
    assert err.message == "Only an owner of this home can do this."


def test_promote_row() -> None:
    assert code("owner", C, "owner", "make_owner", 1) is None  # self: no change
    assert code("owner", T, "member", "make_owner", 1) is None  # promoted
    assert code("owner", T, "owner", "make_owner", 2) is None  # other owner: no change


def test_make_member_row() -> None:
    assert code("owner", C, "owner", "make_member", 2) is None
    assert code("owner", C, "owner", "make_member", 3) is None
    assert code("owner", C, "owner", "make_member", 1) == "last_owner"
    assert code("owner", T, "member", "make_member", 1) is None  # no change
    assert code("owner", T, "owner", "make_member", 2) == "cannot_change_owner"


def test_delete_row() -> None:
    assert code("owner", C, "owner", "delete", 2) == "use_delete_my_account"
    assert code("owner", C, "owner", "delete", 1) == "use_delete_my_account"
    assert code("owner", T, "member", "delete", 1) is None
    assert code("owner", T, "owner", "delete", 2) == "cannot_delete_owner"


def test_exact_messages_and_statuses() -> None:
    cases = {
        ("make_member", C, "owner", 1): (
            409,
            "A home needs at least one owner. Make someone else an owner before you step down.",
        ),
        ("make_member", T, "owner", 2): (
            403,
            "You can't change another owner's role. Only they can step down.",
        ),
        ("delete", T, "owner", 2): (403, "You can't delete another owner's account."),
        ("delete", C, "owner", 2): (
            403,
            "To delete your own account, use Delete my account on the Account page.",
        ),
    }
    for (action, target, role, n), (status, message) in cases.items():
        err = check_action(C, "owner", target, role, action, n)  # type: ignore[arg-type]
        assert err is not None
        assert (err.status, err.message) == (status, message)


def test_actions_for_self_as_last_owner() -> None:
    assert allowed_actions(C, "owner", C, "owner", 1) == []


def test_actions_for_self_with_another_owner() -> None:
    assert allowed_actions(C, "owner", C, "owner", 2) == ["make_member"]


def test_actions_for_another_member() -> None:
    assert allowed_actions(C, "owner", T, "member", 1) == ["make_owner", "delete"]


def test_actions_for_another_owner() -> None:
    assert allowed_actions(C, "owner", T, "owner", 2) == []


def test_member_caller_is_offered_nothing() -> None:
    for target, role in ((C, "member"), (T, "member"), (T, "owner")):
        assert allowed_actions(C, "member", target, role, 1) == []  # type: ignore[arg-type]
