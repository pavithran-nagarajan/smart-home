"""Injectable clock. Production code calls now(); tests swap the source with set_clock()."""

from collections.abc import Callable
from datetime import UTC, datetime

_default: Callable[[], datetime] = lambda: datetime.now(UTC)  # noqa: E731
_source: Callable[[], datetime] = _default


def now() -> datetime:
    """Current time as an aware UTC datetime."""
    return _source()


def set_clock(source: Callable[[], datetime]) -> None:
    global _source
    _source = source


def reset_clock() -> None:
    global _source
    _source = _default
