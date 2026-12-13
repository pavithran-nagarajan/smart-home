"""The mobile country table and messages must match app/core/phone.py (design 5.2, 8)."""

import re
from pathlib import Path

import pytest

from app.core.phone import PHONE_COUNTRIES, length_error

_ROOT = Path(__file__).resolve().parents[2] / "smart-home-mobile-app" / "src" / "auth"
_COUNTRIES_TS = _ROOT / "phoneCountries.ts"
_VALIDATION_TS = _ROOT / "validation.ts"

pytestmark = pytest.mark.skipif(not _COUNTRIES_TS.exists(), reason="mobile app not checked out")


def test_country_tables_are_identical_and_in_the_same_order() -> None:
    text = _COUNTRIES_TS.read_text(encoding="utf-8")
    rows = re.findall(
        r"\{\s*iso:\s*'(\w+)',\s*name:\s*'([^']+)',\s*dialCode:\s*'(\+\d+)',\s*digits:\s*(\d+)\s*\}",
        text,
    )
    mobile = [(iso, name, dial, int(n)) for iso, name, dial, n in rows]
    server = [(c.iso, c.name, c.dial_code, c.digits) for c in PHONE_COUNTRIES]
    assert mobile == server


def test_default_country_is_the_first_entry() -> None:
    text = _COUNTRIES_TS.read_text(encoding="utf-8")
    match = re.search(r"DEFAULT_PHONE_COUNTRY[^=]*=\s*'(\w+)'", text)
    assert match is not None
    assert match.group(1) == PHONE_COUNTRIES[0].iso == "IN"


def test_digits_only_message_is_identical() -> None:
    from app.core.phone import DIGITS_ERROR

    text = _COUNTRIES_TS.read_text(encoding="utf-8")
    match = re.search(r"PHONE_DIGITS_ONLY_MESSAGE\s*=\s*'([^']+)'", text)
    assert match is not None
    assert match.group(1) == DIGITS_ERROR


def test_length_message_template_matches_the_server() -> None:
    text = _COUNTRIES_TS.read_text(encoding="utf-8")
    # Mobile: `Enter ${article} ${country.digits}-digit phone number for ${country.name}.`
    assert "`Enter ${article} ${country.digits}-digit phone number for ${country.name}.`" in text
    assert "startsWith('8') ? 'an' : 'a'" in text
    assert [length_error(c) for c in PHONE_COUNTRIES] == [
        "Enter a 10-digit phone number for India.",
        "Enter an 8-digit phone number for Singapore.",
    ]


def test_mobile_validation_uses_ascii_digit_regex() -> None:
    assert "/^[0-9]+$/" in _VALIDATION_TS.read_text(encoding="utf-8")
