from __future__ import annotations

import ipaddress
import json
import os
import socket
import time
from typing import Any, Literal
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from .auth import CurrentUser
from .crypto import CredentialConfigurationError, decrypt_secret, encrypt_secret
from .db import connection

router = APIRouter(prefix="/agent", tags=["agent"])
PROVIDERS = frozenset({"openai", "openai-compatible"})


class CredentialUpdate(BaseModel):
    provider: str = Field(min_length=2, max_length=40)
    model: str = Field(min_length=1, max_length=160)
    apiBase: str = Field(min_length=8, max_length=500)
    apiKey: str = Field(min_length=8, max_length=4096)

    @field_validator("provider")
    @classmethod
    def validate_provider(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in PROVIDERS:
            raise ValueError("Unsupported model provider")
        return normalized


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1, max_length=100_000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=100)
    temperature: float = Field(default=0.3, ge=0, le=2)
    maxTokens: int = Field(default=1200, ge=1, le=16_000)


def _now() -> int:
    return int(time.time())


def _audit(user_id: str, event: str, metadata: dict[str, Any] | None = None) -> None:
    with connection() as conn:
        conn.execute(
            """INSERT INTO security_audit_log(actor_user_id, event_type, target_type, target_id, metadata, created_at)
               VALUES (%s, %s, 'agent_model_credential', %s, %s, %s)""",
            (user_id, event, user_id, json.dumps(metadata or {}), _now()),
        )


def _safe_api_base(value: str) -> str:
    base = value.strip().rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme not in {"https", "http"} or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(422, "API base must be a valid HTTP(S) URL without embedded credentials")
    allow_private = os.getenv("DEEPCANVAS_ALLOW_PRIVATE_MODEL_HOSTS", "false").lower() == "true"
    if parsed.scheme != "https" and not allow_private:
        raise HTTPException(422, "Model API must use HTTPS")
    try:
        address = ipaddress.ip_address(parsed.hostname)
        if (address.is_private or address.is_loopback or address.is_link_local) and not allow_private:
            raise HTTPException(422, "Private model hosts are disabled")
    except ValueError:
        if parsed.hostname.lower() in {"localhost", "localhost.localdomain"} and not allow_private:
            raise HTTPException(422, "Private model hosts are disabled")
        if not allow_private:
            try:
                resolved = {item[4][0] for item in socket.getaddrinfo(parsed.hostname, parsed.port or 443)}
            except socket.gaierror as exc:
                raise HTTPException(422, "Model API hostname could not be resolved") from exc
            for item in resolved:
                address = ipaddress.ip_address(item)
                if address.is_private or address.is_loopback or address.is_link_local or address.is_reserved:
                    raise HTTPException(422, "Model API hostname resolves to a private address")
    return base


def _credential(user_id: str) -> dict[str, Any] | None:
    with connection() as conn:
        return conn.execute("SELECT * FROM agent_model_credentials WHERE user_id = %s", (user_id,)).fetchone()


def _public(row: dict[str, Any] | None) -> dict[str, Any]:
    if not row:
        return {"configured": False}
    return {
        "configured": True, "provider": row["provider"], "model": row["model"],
        "apiBase": row["api_base"], "keyHint": row["key_hint"], "enabled": row["enabled"],
        "updatedAt": row["updated_at"], "lastTestedAt": row["last_tested_at"],
        "lastTestOk": row["last_test_ok"],
    }


@router.get("/model-credential")
def get_model_credential(user: CurrentUser) -> dict[str, Any]:
    return _public(_credential(user["id"]))


@router.put("/model-credential")
def put_model_credential(body: CredentialUpdate, user: CurrentUser) -> dict[str, Any]:
    api_base = _safe_api_base(body.apiBase)
    key = body.apiKey.strip()
    if not key:
        raise HTTPException(422, "API key is required")
    try:
        encrypted = encrypt_secret(key, user_id=user["id"], provider=body.provider)
    except CredentialConfigurationError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Credential vault is not configured") from exc
    now = _now()
    hint = f"••••{key[-4:]}"
    with connection() as conn:
        conn.execute(
            """INSERT INTO agent_model_credentials
               (user_id, provider, model, api_base, encrypted_api_key, key_hint, enabled, created_at, updated_at)
               VALUES (%s, %s, %s, %s, %s, %s, TRUE, %s, %s)
               ON CONFLICT(user_id) DO UPDATE SET provider=excluded.provider, model=excluded.model,
               api_base=excluded.api_base, encrypted_api_key=excluded.encrypted_api_key,
               key_hint=excluded.key_hint, enabled=TRUE, updated_at=excluded.updated_at,
               last_tested_at=NULL, last_test_ok=NULL""",
            (user["id"], body.provider, body.model.strip(), api_base, encrypted, hint, now, now),
        )
    _audit(user["id"], "agent.model_credential.updated", {"provider": body.provider, "model": body.model.strip()})
    return _public(_credential(user["id"]))


@router.delete("/model-credential")
def delete_model_credential(user: CurrentUser) -> dict[str, bool]:
    with connection() as conn:
        conn.execute("DELETE FROM agent_model_credentials WHERE user_id = %s", (user["id"],))
    _audit(user["id"], "agent.model_credential.deleted")
    return {"ok": True}


async def _completion(row: dict[str, Any], messages: list[dict[str, str]], temperature: float, max_tokens: int) -> str:
    if row["provider"] not in {"openai", "openai-compatible"}:
        raise HTTPException(409, "This provider connector is not enabled yet")
    try:
        key = decrypt_secret(row["encrypted_api_key"], user_id=row["user_id"], provider=row["provider"])
    except Exception as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Stored credential is unavailable") from exc
    url = row["api_base"].rstrip("/")
    if not url.endswith("/chat/completions"):
        url += "/chat/completions"
    payload = {"model": row["model"], "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10), follow_redirects=False) as client:
            response = await client.post(url, headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"}, json=payload)
        response.raise_for_status()
        data = response.json()
        content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
        if not isinstance(content, str) or not content.strip():
            raise ValueError("empty model response")
        return content
    except httpx.HTTPStatusError as exc:
        detail = "Model provider rejected the request"
        if exc.response.status_code in {401, 403}: detail = "Model provider rejected the API key"
        raise HTTPException(502, detail) from exc
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502, "Model provider could not be reached or returned an invalid response") from exc


@router.post("/model-credential/test")
async def test_model_credential(user: CurrentUser) -> dict[str, Any]:
    row = _credential(user["id"])
    if not row:
        raise HTTPException(409, "Configure a model first")
    ok = False
    try:
        await _completion(row, [{"role": "user", "content": "Reply with OK."}], 0, 8)
        ok = True
        return {"ok": True}
    finally:
        with connection() as conn:
            conn.execute("UPDATE agent_model_credentials SET last_tested_at=%s, last_test_ok=%s WHERE user_id=%s", (_now(), ok, user["id"]))
        _audit(user["id"], "agent.model_credential.tested", {"ok": ok})


@router.post("/chat")
async def chat(body: ChatRequest, user: CurrentUser) -> dict[str, Any]:
    row = _credential(user["id"])
    if not row or not row["enabled"]:
        raise HTTPException(409, "Configure a model in Agent Settings before using chat")
    content = await _completion(row, [item.model_dump() for item in body.messages], body.temperature, body.maxTokens)
    return {"content": content, "provider": row["provider"], "model": row["model"]}
