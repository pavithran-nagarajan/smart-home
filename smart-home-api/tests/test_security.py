import hashlib

from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.security import (
    DUMMY_HASH,
    hash_password,
    hash_token,
    new_session_token,
    verify_password,
)


def test_hash_and_verify_roundtrip() -> None:
    hashed = hash_password("correct horse")
    assert hashed.startswith("$argon2id$")
    assert hashed != "correct horse"
    assert verify_password("correct horse", hashed) == (True, None)


def test_wrong_password_fails() -> None:
    hashed = hash_password("correct horse")
    assert verify_password("wrong", hashed) == (False, None)
    assert verify_password("", hashed) == (False, None)


def test_hashes_are_salted() -> None:
    assert hash_password("same") != hash_password("same")


def test_unicode_password() -> None:
    hashed = hash_password("pässwörd-🔑")
    assert verify_password("pässwörd-🔑", hashed)[0] is True


def test_malformed_hash_is_a_failure_not_an_error() -> None:
    assert verify_password("x", "not-a-hash") == (False, None)
    assert verify_password("x", "") == (False, None)


def test_rehash_returned_when_parameters_are_outdated() -> None:
    weak = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8, parallelism=1),)).hash("pw")
    valid, new_hash = verify_password("pw", weak)
    assert valid is True
    assert new_hash is not None
    assert new_hash != weak
    assert verify_password("pw", new_hash) == (True, None)


def test_no_rehash_on_wrong_password_with_outdated_hash() -> None:
    weak = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8, parallelism=1),)).hash("pw")
    assert verify_password("nope", weak) == (False, None)


def test_dummy_hash_is_valid_and_never_matches() -> None:
    assert DUMMY_HASH.startswith("$argon2id$")
    assert verify_password("anything", DUMMY_HASH) == (False, None)
    assert verify_password("", DUMMY_HASH) == (False, None)


def test_token_length_and_charset() -> None:
    token = new_session_token()
    assert len(token) == 43  # 32 random bytes, urlsafe base64 without padding
    assert all(c.isalnum() or c in "-_" for c in token)


def test_tokens_are_unique() -> None:
    assert len({new_session_token() for _ in range(500)}) == 500


def test_hash_token_is_sha256_hex_and_stable() -> None:
    digest = hash_token("abc")
    assert digest == hashlib.sha256(b"abc").hexdigest()
    assert len(digest) == 64
    assert hash_token("abc") == digest
    assert hash_token("abd") != digest
    assert digest != "abc"
