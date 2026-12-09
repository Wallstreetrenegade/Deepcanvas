from __future__ import annotations

import hashlib
import base64
import hmac
import os
import secrets
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, EmailStr, Field

from .db import connection

router = APIRouter(prefix="/auth", tags=["auth"])
SESSION_TTL_SECONDS = int(os.getenv("DEEPCANVAS_SESSION_TTL_SECONDS", str(12 * 60 * 60)))
MAX_SESSIONS_PER_USER = int(os.getenv("DEEPCANVAS_MAX_SESSIONS_PER_USER", "3"))
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_MAX_FAILURES = 10


class SignInRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=512)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _bearer_token(authorization: str | None) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    return token.strip()


def _verify_password(password: str, expected_hash: str, salt: str, iterations: int) -> bool:
    try:
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), base64.b64decode(salt.encode("ascii")), iterations
        )
        actual = base64.b64encode(digest).decode("ascii")
        return hmac.compare_digest(actual, expected_hash)
    except (ValueError, TypeError):
        return False


def bearer_token(authorization: Annotated[str | None, Header()] = None) -> str:
    return _bearer_token(authorization)


def current_user(authorization: Annotated[str | None, Header()] = None) -> dict[str, Any]:
    token = _bearer_token(authorization)
    now = int(time.time())
    with connection() as conn:
        row = conn.execute(
            """SELECT u.id, u.email, u.display_name, u.created_at, u.updated_at
               FROM sessions s JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = %s AND s.expires_at > %s""",
            (_token_hash(token), now),
        ).fetchone()
        if not row:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
        conn.execute(
            "UPDATE sessions SET last_seen_at = %s WHERE token_hash = %s",
            (now, _token_hash(token)),
        )
    return {
        "id": row["id"],
        "email": row["email"],
        "displayName": row["display_name"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


CurrentUser = Annotated[dict[str, Any], Depends(current_user)]


@router.post("/signin")
def signin(body: SignInRequest) -> dict[str, Any]:
    email = body.email.lower().strip()
    now = int(time.time())
    with connection() as conn:
        conn.execute("DELETE FROM login_attempts WHERE attempted_at < %s", (now - LOGIN_WINDOW_SECONDS,))
        failures = conn.execute(
            "SELECT COUNT(*) AS count FROM login_attempts WHERE email = %s AND attempted_at >= %s",
            (email, now - LOGIN_WINDOW_SECONDS),
        ).fetchone()["count"]
        if int(failures) >= LOGIN_MAX_FAILURES:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Try again in 15 minutes")
        row = conn.execute("SELECT * FROM users WHERE email = %s", (email,)).fetchone()
        if not row or not _verify_password(
            body.password, row["password_hash"], row["salt"], int(row["iterations"])
        ):
            conn.execute("INSERT INTO login_attempts(email, attempted_at) VALUES (%s, %s)", (email, now))
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")

        conn.execute("DELETE FROM login_attempts WHERE email = %s", (email,))
        conn.execute("DELETE FROM sessions WHERE expires_at <= %s", (now,))
        stale = conn.execute(
            """SELECT token_hash FROM sessions WHERE user_id = %s
               ORDER BY last_seen_at DESC OFFSET %s""",
            (row["id"], max(0, MAX_SESSIONS_PER_USER - 1)),
        ).fetchall()
        if stale:
            conn.executemany("DELETE FROM sessions WHERE token_hash = %s", [(item["token_hash"],) for item in stale])
        token = secrets.token_urlsafe(40)
        expires_at = now + max(900, SESSION_TTL_SECONDS)
        conn.execute(
            """INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at)
               VALUES (%s, %s, %s, %s, %s)""",
            (_token_hash(token), row["id"], now, expires_at, now),
        )
    return {
        "user": {
            "id": row["id"], "email": row["email"], "displayName": row["display_name"],
            "createdAt": row["created_at"], "updatedAt": row["updated_at"],
        },
        "token": token,
        "expiresAt": expires_at,
    }


@router.get("/me")
def me(user: CurrentUser) -> dict[str, Any]:
    return {"user": user}


@router.post("/signout")
def signout(token: Annotated[str, Depends(bearer_token)]) -> dict[str, bool]:
    with connection() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = %s", (_token_hash(token),))
    return {"ok": True}
