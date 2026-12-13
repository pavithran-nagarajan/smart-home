import uuid
from typing import Literal

from pydantic import BaseModel


class HomeOut(BaseModel):
    """This server's home with the caller's role (one server is one home, ADR 0005)."""

    server_id: uuid.UUID
    name: str | None
    role: Literal["owner", "member"]
