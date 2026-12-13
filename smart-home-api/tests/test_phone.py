import re

import pytest

from app.core.phone import PHONE_COUNTRIES, validate_phone

COUNTRY_MSG = "Choose India (+91) or Singapore (+65)."
DIGITS_MSG = "Use digits only, without the country code."
IN_LEN = "Enter a 10-digit phone number for India."
SG_LEN = "Enter an 8-digit phone number for Singapore."
ARABIC_INDIC = "٩٨٧٦٥٤٣٢١٠"
FULL_WIDTH = "９８７６５４３２１０"


def test_table_order_and_lengths() -> None:
    assert [(c.iso, c.name, c.dial_code, c.digits) for c in PHONE_COUNTRIES] == [
        ("IN", "India", "+91", 10),
        ("SG", "Singapore", "+65", 8),
    ]
    assert [c.name for c in PHONE_COUNTRIES] == sorted(c.name for c in PHONE_COUNTRIES)


@pytest.mark.parametrize("phone", ["+919876543210", "+6581234567", "+910123456789", "+6501234567"])
def test_valid(phone: str) -> None:
    assert validate_phone(phone) == phone


@pytest.mark.parametrize(
    ("phone", "message"),
    [
        ("+91987654321", IN_LEN),
        ("+9198765432101", IN_LEN),
        ("+9109876543210", IN_LEN),  # leading 0 counts as a digit: 11 digits
        ("+6581234", SG_LEN),
        ("+658123456", SG_LEN),
        ("+65812345678", SG_LEN),
        ("+91", IN_LEN),
        ("+65", SG_LEN),
        ("+91 9876543210", DIGITS_MSG),
        ("+91-98765-43210", DIGITS_MSG),
        ("+9198765abcde", DIGITS_MSG),
        ("+65 8123 4567", DIGITS_MSG),
        ("+91" + ARABIC_INDIC, DIGITS_MSG),
        ("+91" + FULL_WIDTH, DIGITS_MSG),
        ("+12025550123", COUNTRY_MSG),
        ("+447911123456", COUNTRY_MSG),
        ("919876543210", COUNTRY_MSG),
        ("+0123456789", COUNTRY_MSG),
        ("+12345678", COUNTRY_MSG),
        ("+123456789012345", COUNTRY_MSG),
        ("abc", COUNTRY_MSG),
    ],
)
def test_invalid(phone: str, message: str) -> None:
    with pytest.raises(ValueError, match=f"^{re.escape(message)}$"):
        validate_phone(phone)
