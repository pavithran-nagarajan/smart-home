"""In-memory sliding-window rate limiting for the auth endpoints.

Counts live in process memory and reset on restart, which is acceptable for the single API
process of this stage (design section 9).
"""

import math
from collections import deque
from datetime import datetime, timedelta

from fastapi import Request

from app.core import clock
from app.core.config import Settings
from app.core.errors import AppError

IP_WINDOW = timedelta(minutes=1)
LOGIN_FAIL_WINDOW = timedelta(minutes=15)
_PRUNE_AT = 10_000  # entries; bounds memory if someone sprays many distinct keys

RATE_LIMIT_MESSAGE = "Too many attempts. Try again in a minute."


def rate_limited(retry_after: int) -> AppError:
    return AppError(
        "rate_limited",
        RATE_LIMIT_MESSAGE,
        429,
        headers={"Retry-After": str(max(1, retry_after))},
    )


class SlidingWindow:
    """Event timestamps per key, kept for one window."""

    def __init__(self, window: timedelta) -> None:
        self.window = window
        self._events: dict[str, deque[datetime]] = {}

    def _trim(self, key: str, now: datetime) -> deque[datetime]:
        events = self._events.setdefault(key, deque())
        cutoff = now - self.window
        while events and events[0] <= cutoff:
            events.popleft()
        if not events:
            self._events.pop(key, None)
        return events

    def count(self, key: str, now: datetime) -> int:
        return len(self._trim(key, now))

    def retry_after(self, key: str, now: datetime) -> int:
        events = self._trim(key, now)
        if not events:
            return 1
        return max(1, math.ceil((events[0] + self.window - now).total_seconds()))

    def add(self, key: str, now: datetime) -> None:
        if len(self._events) >= _PRUNE_AT:
            self._prune(now)
        self._trim(key, now)
        self._events.setdefault(key, deque()).append(now)

    def clear(self, key: str) -> None:
        self._events.pop(key, None)

    def reset(self) -> None:
        self._events.clear()

    def _prune(self, now: datetime) -> None:
        for key in list(self._events):
            self._trim(key, now)


class AuthRateLimiter:
    def __init__(self) -> None:
        self._ip = SlidingWindow(IP_WINDOW)
        self._login_fails = SlidingWindow(LOGIN_FAIL_WINDOW)

    def hit_ip(self, ip: str, settings: Settings) -> None:
        """Count one auth request from this IP; raise 429 if over the per-minute limit."""
        now = clock.now()
        if self._ip.count(ip, now) >= settings.auth_rate_limit_per_minute:
            raise rate_limited(self._ip.retry_after(ip, now))
        self._ip.add(ip, now)

    def check_login(self, email: str, settings: Settings) -> None:
        """Raise 429 if this email already has too many failed logins in the window."""
        now = clock.now()
        if self._login_fails.count(email, now) >= settings.login_fails_per_email:
            raise rate_limited(self._login_fails.retry_after(email, now))

    def record_login_failure(self, email: str) -> None:
        self._login_fails.add(email, clock.now())

    def clear_login_failures(self, email: str) -> None:
        self._login_fails.clear(email)

    def reset(self) -> None:
        self._ip.reset()
        self._login_fails.reset()


class ActionRateLimiter:
    """Per signed-in user limit across member, registration and delete-account actions."""

    def __init__(self) -> None:
        self._actions = SlidingWindow(IP_WINDOW)

    def hit(self, user_id: str, settings: Settings) -> None:
        now = clock.now()
        if self._actions.count(user_id, now) >= settings.member_actions_per_minute:
            raise rate_limited(self._actions.retry_after(user_id, now))
        self._actions.add(user_id, now)

    def reset(self) -> None:
        self._actions.reset()


auth_limiter = AuthRateLimiter()
action_limiter = ActionRateLimiter()


def get_rate_limiter() -> AuthRateLimiter:
    return auth_limiter


def get_action_limiter() -> ActionRateLimiter:
    return action_limiter


def reset_rate_limiters() -> None:
    """Test hook: clear every in-memory limiter."""
    auth_limiter.reset()
    action_limiter.reset()


def client_ip(request: Request, settings: Settings) -> str:
    """Client IP. Proxy headers are only honoured when TRUST_PROXY_HEADERS is true."""
    if settings.trust_proxy_headers:
        cf = request.headers.get("cf-connecting-ip", "").strip()
        if cf:
            return cf
        xff = request.headers.get("x-forwarded-for", "")
        first = xff.split(",")[0].strip()
        if first:
            return first
    return request.client.host if request.client else "unknown"
