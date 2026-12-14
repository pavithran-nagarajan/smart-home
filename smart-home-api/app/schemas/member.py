import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MemberAction = Literal["make_owner", "make_member", "delete"]
Role = Literal["owner", "member"]


class MemberOut(BaseModel):
    """One person in the home. `actions` are the actions the caller may take on them.

    The phone number is left out on purpose: owners do not need it to manage members.
    """

    user_id: uuid.UUID
    name: str
    email: str
    role: Role
    is_you: bool
    actions: list[MemberAction]


class MembersOut(BaseModel):
    members: list[MemberOut]
    owner_count: int


class MemberRoleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Role


class DeleteAccountIn(BaseModel):
    """Password confirmation for "Delete my account". Never logged."""

    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=1, max_length=128)
