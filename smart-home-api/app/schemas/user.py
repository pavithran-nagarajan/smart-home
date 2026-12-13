import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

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
    homes: list[HomeOut]
