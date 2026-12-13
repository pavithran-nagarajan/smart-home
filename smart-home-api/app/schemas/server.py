import uuid
from typing import Literal

from pydantic import BaseModel

API_VERSION = 1
PRODUCT_MARKER: Literal["smart-home-server"] = "smart-home-server"


class ServerInfoOut(BaseModel):
    product: Literal["smart-home-server"] = PRODUCT_MARKER
    api_version: int = API_VERSION
    server_id: uuid.UUID
