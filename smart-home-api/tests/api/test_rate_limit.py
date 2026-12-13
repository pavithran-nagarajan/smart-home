from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from starlette.requests import Request

from app.core import clock
from app.core.config import Settings
from app.core.rate_limit import SlidingWindow, client_ip
from tests.api.conftest import REGISTER_BODY, register_user

LOGIN = "/api/v1/auth/login"
T0 = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)


class Clock:
    def __init__(self) -> None:
        self.t = T0

    def __call__(self) -> datetime:
        return self.t


@pytest.fixture
def fake_clock() -> Iterator[Clock]:
    c = Clock()
    clock.set_clock(c)
    yield c
    clock.reset_clock()


def bad_login(email: str = "priya@example.com") -> dict[str, str]:
    return {"email": email, "password": "wrong-password"}


async def test_21st_request_per_minute_from_one_ip(
    api: httpx.AsyncClient, fake_clock: Clock
) -> None:
    for i in range(20):
        r = await api.post(LOGIN, json=bad_login(f"u{i}@example.com"))
        assert r.status_code == 401
    r = await api.post(LOGIN, json=bad_login("another@example.com"))
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "rate_limited"
    assert r.json()["error"]["message"] == "Too many attempts. Try again in a minute."
    assert r.headers["retry-after"] == "60"

    fake_clock.t += timedelta(seconds=30)
    r = await api.post(LOGIN, json=bad_login("another@example.com"))
    assert r.status_code == 429
    assert r.headers["retry-after"] == "30"

    fake_clock.t += timedelta(seconds=30)
    assert (await api.post(LOGIN, json=bad_login("another@example.com"))).status_code == 401


async def test_ip_limit_is_shared_across_endpoints(api: httpx.AsyncClient) -> None:
    for i in range(10):
        assert (await api.post(LOGIN, json=bad_login(f"a{i}@example.com"))).status_code == 401
    for _ in range(10):
        r = await api.post("/api/v1/auth/logout")
        assert r.status_code == 401
    assert (await api.post("/api/v1/auth/register", json=REGISTER_BODY)).status_code == 429
    assert (await api.post("/api/v1/auth/logout")).status_code == 429


async def test_other_endpoints_not_limited(api: httpx.AsyncClient) -> None:
    for _ in range(25):
        assert (await api.get("/health")).status_code == 200


async def test_limit_comes_from_settings(api: httpx.AsyncClient, app_settings: Settings) -> None:
    app_settings.auth_rate_limit_per_minute = 2
    assert (await api.post(LOGIN, json=bad_login("a@example.com"))).status_code == 401
    assert (await api.post(LOGIN, json=bad_login("b@example.com"))).status_code == 401
    assert (await api.post(LOGIN, json=bad_login("c@example.com"))).status_code == 429


async def test_sixth_failed_login_for_email_is_429(
    api: httpx.AsyncClient, app_settings: Settings, fake_clock: Clock
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    await register_user(api)
    for _ in range(5):
        assert (await api.post(LOGIN, json=bad_login())).status_code == 401
    r = await api.post(LOGIN, json=bad_login())
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) >= 1
    # even the correct password is refused while locked out
    ok = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert ok.status_code == 429
    # different email is unaffected
    assert (await api.post(LOGIN, json=bad_login("other@example.com"))).status_code == 401
    # case-insensitive: same email key
    assert (await api.post(LOGIN, json=bad_login("PRIYA@example.com"))).status_code == 429

    fake_clock.t += timedelta(minutes=15, seconds=1)
    ok = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert ok.status_code == 200


async def test_email_limit_comes_from_settings(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.login_fails_per_email = 2
    assert (await api.post(LOGIN, json=bad_login())).status_code == 401
    assert (await api.post(LOGIN, json=bad_login())).status_code == 401
    assert (await api.post(LOGIN, json=bad_login())).status_code == 429


async def test_successful_login_clears_failures(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1000
    await register_user(api)
    for _ in range(4):
        await api.post(LOGIN, json=bad_login())
    ok = await api.post(LOGIN, json={"email": "priya@example.com", "password": "a-long-password"})
    assert ok.status_code == 200
    for _ in range(4):
        assert (await api.post(LOGIN, json=bad_login())).status_code == 401


async def test_reset_between_tests_starts_clean(api: httpx.AsyncClient) -> None:
    # autouse fixture resets the limiter, so a full quota is available here again
    for i in range(20):
        assert (await api.post(LOGIN, json=bad_login(f"z{i}@example.com"))).status_code == 401


# ---- client IP / TRUST_PROXY_HEADERS ----


def make_request(headers: dict[str, str], host: str = "10.0.0.5") -> Request:
    return Request(
        {
            "type": "http",
            "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
            "client": (host, 1234),
        }
    )


def test_client_ip_ignores_proxy_headers_by_default() -> None:
    req = make_request({"X-Forwarded-For": "1.2.3.4", "CF-Connecting-IP": "5.6.7.8"})
    assert client_ip(req, Settings(trust_proxy_headers=False)) == "10.0.0.5"


def test_client_ip_uses_proxy_headers_when_trusted() -> None:
    s = Settings(trust_proxy_headers=True)
    assert client_ip(make_request({"CF-Connecting-IP": "5.6.7.8"}), s) == "5.6.7.8"
    assert client_ip(make_request({"X-Forwarded-For": "1.2.3.4, 9.9.9.9"}), s) == "1.2.3.4"
    both = {"X-Forwarded-For": "1.2.3.4", "CF-Connecting-IP": "5.6.7.8"}
    assert client_ip(make_request(both), s) == "5.6.7.8"
    assert client_ip(make_request({}), s) == "10.0.0.5"  # no header: fall back to peer


async def test_untrusted_headers_cannot_dodge_the_limit(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 2
    for i in range(2):
        r = await api.post(LOGIN, json=bad_login(), headers={"X-Forwarded-For": f"1.1.1.{i}"})
        assert r.status_code == 401
    r = await api.post(LOGIN, json=bad_login(), headers={"X-Forwarded-For": "1.1.1.99"})
    assert r.status_code == 429


async def test_trusted_headers_separate_clients(
    api: httpx.AsyncClient, app_settings: Settings
) -> None:
    app_settings.auth_rate_limit_per_minute = 1
    app_settings.trust_proxy_headers = True
    for ip in ("1.1.1.1", "2.2.2.2"):
        r = await api.post(LOGIN, json=bad_login(), headers={"CF-Connecting-IP": ip})
        assert r.status_code == 401
    r = await api.post(LOGIN, json=bad_login(), headers={"CF-Connecting-IP": "1.1.1.1"})
    assert r.status_code == 429


def test_sliding_window_unit() -> None:
    w = SlidingWindow(timedelta(seconds=10))
    w.add("k", T0)
    w.add("k", T0 + timedelta(seconds=5))
    assert w.count("k", T0 + timedelta(seconds=9)) == 2
    assert w.count("k", T0 + timedelta(seconds=10)) == 1
    assert w.retry_after("k", T0 + timedelta(seconds=10)) == 5
    assert w.count("k", T0 + timedelta(seconds=20)) == 0
    w.add("k", T0)
    w.reset()
    assert w.count("k", T0) == 0
