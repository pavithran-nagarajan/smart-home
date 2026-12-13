import hashlib
import secrets

from pwdlib import PasswordHash

_password_hash = PasswordHash.recommended()  # Argon2id, library defaults (ADR 0001)

# A valid hash of a random, discarded password. Verified against when an email is unknown so
# that response time matches the known-email path.
DUMMY_HASH: str = _password_hash.hash(secrets.token_urlsafe(32))


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, stored_hash: str) -> tuple[bool, str | None]:
    """Return (is_valid, new_hash). new_hash is set only when valid and a rehash is needed."""
    try:
        return _password_hash.verify_and_update(password, stored_hash)
    except Exception:
        # Malformed or unrecognised stored hash: treat as a failed login, never as an error.
        return False, None


def new_session_token() -> str:
    """256-bit random URL-safe token. Returned to the client once and never stored."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """SHA-256 hex digest (64 chars), the only form of a token that is stored."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
