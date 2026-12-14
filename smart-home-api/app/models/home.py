import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCDateTime


class HomeMember(Base):
    """A household member of this server (one server is one home, ADR 0005).

    Any number of owners is allowed (ADR 0007); "at least one owner" is kept by the service layer.
    """

    __tablename__ = "home_members"
    __table_args__ = (CheckConstraint("role IN ('owner','member')", name="role_valid"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
