"""Phone country allow-list and validation (design 5.2, ADR 0004).

A phone is stored as one E.164 string: "+", an allowed dial code, then exactly the
country's number of ASCII digits. No leading-digit rules are applied.
"""

import re
from typing import NamedTuple


class PhoneCountry(NamedTuple):
    iso: str
    name: str
    dial_code: str
    digits: int


# Ordered by country name. The mobile app keeps the same table.
PHONE_COUNTRIES: tuple[PhoneCountry, ...] = (
    PhoneCountry("IN", "India", "+91", 10),
    PhoneCountry("SG", "Singapore", "+65", 8),
)

_ASCII_DIGITS = re.compile(r"[0-9]*")

COUNTRY_ERROR = "Choose India (+91) or Singapore (+65)."
DIGITS_ERROR = "Use digits only, without the country code."


def length_error(country: PhoneCountry) -> str:
    article = "an" if str(country.digits).startswith("8") else "a"
    return f"Enter {article} {country.digits}-digit phone number for {country.name}."


def validate_phone(value: str) -> str:
    """Return value unchanged if valid, otherwise raise ValueError with the user message."""
    for country in PHONE_COUNTRIES:
        if value.startswith(country.dial_code):
            rest = value[len(country.dial_code) :]
            if not _ASCII_DIGITS.fullmatch(rest):
                raise ValueError(DIGITS_ERROR)
            if len(rest) != country.digits:
                raise ValueError(length_error(country))
            return value
    raise ValueError(COUNTRY_ERROR)
