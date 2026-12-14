from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings, read from environment variables and an optional .env file."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "production", "test"] = "development"
    database_url: str = "sqlite+aiosqlite:///./data/smart_home.db"
    registration_enabled: bool = True
    session_idle_days: int = 30
    session_max_days: int = 180
    session_touch_interval_minutes: int = 60
    auth_rate_limit_per_minute: int = 20
    login_fails_per_email: int = 5
    member_actions_per_minute: int = 30
    trust_proxy_headers: bool = False
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
