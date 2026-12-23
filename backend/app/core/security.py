"""
Password hashing and JWT token creation/verification.

Two separate signing keys are used for access vs refresh tokens
(JWT_SECRET_KEY / JWT_REFRESH_SECRET_KEY) so a leaked refresh secret
cannot be used to forge access tokens and vice versa.
"""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import bcrypt
import jwt
from fastapi.concurrency import run_in_threadpool

from app.core.config import settings

# PyJWT's base exception — re-exported so callers catch one name
# (previously jose.JWTError). Covers bad signature, expiry, malformed.
JWTError = jwt.PyJWTError

# bcrypt only uses the first 72 bytes of a password; bcrypt>=5 raises
# instead of silently truncating. Truncate explicitly so hashes made
# earlier by passlib (which truncated) still verify.
_BCRYPT_MAX_BYTES = 72


def _to_bcrypt_bytes(value: str) -> bytes:
    return value.encode("utf-8")[:_BCRYPT_MAX_BYTES]


def _bcrypt_hash(password: str) -> str:
    return bcrypt.hashpw(_to_bcrypt_bytes(password), bcrypt.gensalt()).decode("utf-8")


def _bcrypt_verify(plain_password: str, hashed_password: str) -> bool:
    if not hashed_password:
        return False
    try:
        return bcrypt.checkpw(
            _to_bcrypt_bytes(plain_password), hashed_password.encode("utf-8")
        )
    except ValueError:
        # Malformed / non-bcrypt hash stored — treat as a failed match.
        return False

TokenType = Literal["access", "refresh"]


def hash_password(password: str) -> str:
    """Synchronous — kept for non-request contexts (scripts, seeds)."""
    return _bcrypt_hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Synchronous — kept for non-request contexts (scripts, seeds)."""
    return _bcrypt_verify(plain_password, hashed_password)


async def hash_password_async(password: str) -> str:
    """Bcrypt is CPU-bound and takes ~250-300ms per call. Called
    directly (not awaited) inside an async endpoint, it blocks the
    ENTIRE event loop for that duration — every other concurrent
    request on that worker (unrelated users, unrelated endpoints)
    stalls until it's done. Offloading to FastAPI's threadpool lets
    other requests keep being served concurrently while this runs."""
    return await run_in_threadpool(_bcrypt_hash, password)


async def verify_password_async(plain_password: str, hashed_password: str) -> bool:
    return await run_in_threadpool(_bcrypt_verify, plain_password, hashed_password)


def _secret_for(token_type: TokenType) -> str:
    return (
        settings.JWT_SECRET_KEY
        if token_type == "access"
        else settings.JWT_REFRESH_SECRET_KEY
    )


def create_token(
    subject: str,
    token_type: TokenType,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    if token_type == "access":
        expire = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    else:
        expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

    payload: dict[str, Any] = {
        "sub": subject,
        "type": token_type,
        "iat": now,
        "exp": expire,
        "jti": str(uuid.uuid4()),
    }
    if extra_claims:
        payload.update(extra_claims)

    return jwt.encode(payload, _secret_for(token_type), algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str, token_type: TokenType) -> dict[str, Any]:
    """Raises JWTError (jwt.PyJWTError) if invalid, expired, or wrong type."""
    payload = jwt.decode(
        token, _secret_for(token_type), algorithms=[settings.JWT_ALGORITHM]
    )
    if payload.get("type") != token_type:
        raise JWTError("Unexpected token type")
    return payload


def create_token_pair(user_id: uuid.UUID) -> tuple[str, str]:
    """Returns (access_token, refresh_token)."""
    sub = str(user_id)
    return create_token(sub, "access"), create_token(sub, "refresh")