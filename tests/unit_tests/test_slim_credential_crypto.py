from __future__ import annotations

import base64
import os

import pytest

from backend.deepcanvas_api.crypto import CredentialConfigurationError, decrypt_secret, encrypt_secret


@pytest.fixture(autouse=True)
def credential_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEEPCANVAS_CREDENTIAL_MASTER_KEY", base64.urlsafe_b64encode(os.urandom(32)).decode())


def test_secret_round_trip_does_not_embed_plaintext() -> None:
    encrypted = encrypt_secret("sk-example-private", user_id="user-a", provider="openai")
    assert "sk-example-private" not in encrypted
    assert decrypt_secret(encrypted, user_id="user-a", provider="openai") == "sk-example-private"


def test_secret_is_bound_to_user_and_provider() -> None:
    encrypted = encrypt_secret("sk-example-private", user_id="user-a", provider="openai")
    with pytest.raises(Exception):
        decrypt_secret(encrypted, user_id="user-b", provider="openai")
    with pytest.raises(Exception):
        decrypt_secret(encrypted, user_id="user-a", provider="openai-compatible")


def test_missing_master_key_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DEEPCANVAS_CREDENTIAL_MASTER_KEY")
    with pytest.raises(CredentialConfigurationError):
        encrypt_secret("secret-value", user_id="user-a", provider="openai")
