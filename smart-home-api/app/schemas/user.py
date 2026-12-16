import uuid
from datetime import datetime
from typing import Any

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    TypeAdapter,
    ValidationError,
    field_validator,
)

from app.core.phone import validate_phone
from app.schemas.home import HomeOut


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str
    phone: str | None
    created_at: datetime


class MeOut(BaseModel):
    user: UserOut
    home: HomeOut


_EMAIL_ADAPTER: TypeAdapter[str] = TypeAdapter(EmailStr)
NAME_REQUIRED = "Enter your name."
NAME_TOO_LONG = "Name must be at most 100 characters."
EMAIL_INVALID = "Enter a valid email address."
EMAIL_TOO_LONG = "Email must be at most 254 characters."


class UpdateMeIn(BaseModel):
    """Edit my own details. Absent keys stay as they are; `phone` null or "" removes it.

    Use `model_fields_set` to tell "absent" from null. `current_password` is only read when the
    email changes. Never log this body.
    """

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    email: str | None = None
    phone: str | None = None
    current_password: str | None = Field(default=None, max_length=128)

    @field_validator("name", mode="before")
    @classmethod
    def _check_name(cls, value: Any) -> Any:
        if not isinstance(value, str):
            raise ValueError(NAME_REQUIRED)
        value = value.strip()
        if not value:
            raise ValueError(NAME_REQUIRED)
        if len(value) > 100:
            raise ValueError(NAME_TOO_LONG)
        return value

    @field_validator("email", mode="before")
    @classmethod
    def _check_email(cls, value: Any) -> Any:
        if not isinstance(value, str):
            raise ValueError(EMAIL_INVALID)
        value = value.strip().lower()
        if len(value) > 254:
            raise ValueError(EMAIL_TOO_LONG)
        try:
            return _EMAIL_ADAPTER.validate_python(value).lower()
        except ValidationError:
            raise ValueError(EMAIL_INVALID) from None

    @field_validator("phone", mode="before")
    @classmethod
    def _check_phone(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, str):
            return value  # the type check reports it
        value = value.strip()
        return validate_phone(value) if value else None
