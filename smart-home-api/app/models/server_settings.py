import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, Integer, String, Uuid, true
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCDateTime


class ServerSettings(Base):
    """Exactly one row (id = 1): this server's identity and home name (ADR 0005).

    Also holds the registration switch (ADR 0008) and the household lock column (ADR 0007).
    """

    __tablename__ = "server_settings"
    __table_args__ = (CheckConstraint("id = 1", name="single_row"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False, default=1)
    server_id: Mapped[uuid.UUID] = mapped_column(Uuid, unique=True, default=uuid.uuid4)
    home_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime)
    registration_open: Mapped[bool] = mapped_column(Boolean, server_default=true())
    members_version: Mapped[int] = mapped_column(Integer, server_default="0")
