import uuid
from typing import Literal

from pydantic import BaseModel


class HomeOut(BaseModel):
    id: uuid.UUID
    name: str
    role: Literal["owner", "member"]
