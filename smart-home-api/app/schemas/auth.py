import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationInfo, field_validator

from app.schemas.home import HomeOut
from app.schemas.user import UserOut

_PHONE_RE = re.compile(r"^\+[1-9]\d{7,14}$")
_MAX_EMAIL = 254


def _normalise_email(value: Any) -> Any:
    return value.strip().lower() if isinstance(value, str) else value


def _check_email_length(value: str) -> str:
    if len(value) > _MAX_EMAIL:
        raise ValueError("Email must be at most 254 characters.")
    return value


class RegisterIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    phone: str | None = None
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email", mode="before")
    @classmethod
    def _normalise(cls, value: Any) -> Any:
        return _normalise_email(value)

    @field_validator("email", mode="after")
    @classmethod
    def _email_length(cls, value: str) -> str:
        return _check_email_length(value)

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: Any) -> Any:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("phone", mode="after")
    @classmethod
    def _check_phone(cls, value: str | None) -> str | None:
        if value is not None and not _PHONE_RE.fullmatch(value):
            raise ValueError("Enter a phone number like +919876543210.")
        return value

    @field_validator("password", mode="after")
    @classmethod
    def _password_not_email(cls, value: str, info: ValidationInfo) -> str:
        email = info.data.get("email")
        if isinstance(email, str) and value.lower() == email.lower():
            raise ValueError("Password must not be the same as your email.")
        return value


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def _normalise(cls, value: Any) -> Any:
        return _normalise_email(value)

    @field_validator("email", mode="after")
    @classmethod
    def _email_length(cls, value: str) -> str:
        return _check_email_length(value)


class AuthOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_at: datetime
    user: UserOut
    home: HomeOut
