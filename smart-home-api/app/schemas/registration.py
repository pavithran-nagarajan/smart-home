from pydantic import BaseModel, ConfigDict, StrictBool


class RegistrationOut(BaseModel):
    """`open` is the effective state; `locked` means REGISTRATION_ENABLED=false (ADR 0008)."""

    open: bool
    locked: bool


class RegistrationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    open: StrictBool


class RegistrationStatusOut(BaseModel):
    open: bool
