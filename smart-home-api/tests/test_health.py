import httpx
import pytest

from app.core.config import Settings

_ENV_VARS = [
    "APP_ENV", "DATABASE_URL", "REGISTRATION_ENABLED", "SESSION_IDLE_DAYS", "SESSION_MAX_DAYS",
    "SESSION_TOUCH_INTERVAL_MINUTES", "AUTH_RATE_LIMIT_PER_MINUTE", "LOGIN_FAILS_PER_EMAIL",
    "MEMBER_ACTIONS_PER_MINUTE", "TRUST_PROXY_HEADERS", "LOG_LEVEL",
]  # fmt: skip


async def test_health_ok(client: httpx.AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in _ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.app_env == "development"
    assert s.database_url == "sqlite+aiosqlite:///./data/smart_home.db"
    assert s.registration_enabled is True
    assert s.session_idle_days == 30
    assert s.session_max_days == 180
    assert s.session_touch_interval_minutes == 60
    assert s.auth_rate_limit_per_minute == 20
    assert s.login_fails_per_email == 5
    assert s.member_actions_per_minute == 30
    assert s.trust_proxy_headers is False
    assert s.log_level == "INFO"


def test_settings_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("REGISTRATION_ENABLED", "false")
    monkeypatch.setenv("APP_ENV", "test")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.registration_enabled is False
    assert s.app_env == "test"
