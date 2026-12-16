import uuid
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, field_validator


class HomeOut(BaseModel):
    """This server's home with the caller's role (one server is one home, ADR 0005)."""

    server_id: uuid.UUID
    name: str | None
    role: Literal["owner", "member"]


HOME_NAME_REQUIRED = "Enter a name for your home."
HOME_NAME_TOO_LONG = "Home name must be at most 100 characters."


class HomeUpdateIn(BaseModel):
    """Rename the home (owners only)."""

    model_config = ConfigDict(extra="forbid")

    name: str

    @field_validator("name", mode="before")
    @classmethod
    def _check_name(cls, value: Any) -> Any:
        if not isinstance(value, str):
            raise ValueError(HOME_NAME_REQUIRED)
        value = value.strip()
        if not value:
            raise ValueError(HOME_NAME_REQUIRED)
        if len(value) > 100:
            raise ValueError(HOME_NAME_TOO_LONG)
        return value
