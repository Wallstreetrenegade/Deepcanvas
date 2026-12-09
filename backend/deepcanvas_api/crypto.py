from __future__ import annotations

import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class CredentialConfigurationError(RuntimeError):
    pass


def _master_key() -> bytes:
    encoded = os.getenv("DEEPCANVAS_CREDENTIAL_MASTER_KEY", "").strip()
    if not encoded:
        raise CredentialConfigurationError("DEEPCANVAS_CREDENTIAL_MASTER_KEY is required")
    try:
        key = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    except Exception as exc:
        raise CredentialConfigurationError("Credential master key is not valid base64") from exc
    if len(key) != 32:
        raise CredentialConfigurationError("Credential master key must decode to exactly 32 bytes")
    return key


def encrypt_secret(secret: str, *, user_id: str, provider: str) -> str:
    nonce = os.urandom(12)
    aad = f"deepcanvas:v1:{user_id}:{provider}".encode("utf-8")
    ciphertext = AESGCM(_master_key()).encrypt(nonce, secret.encode("utf-8"), aad)
    return "v1." + base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii").rstrip("=")


def decrypt_secret(value: str, *, user_id: str, provider: str) -> str:
    version, separator, encoded = value.partition(".")
    if version != "v1" or not separator:
        raise CredentialConfigurationError("Unsupported encrypted credential version")
    raw = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
    if len(raw) < 29:
        raise CredentialConfigurationError("Encrypted credential is invalid")
    aad = f"deepcanvas:v1:{user_id}:{provider}".encode("utf-8")
    return AESGCM(_master_key()).decrypt(raw[:12], raw[12:], aad).decode("utf-8")
