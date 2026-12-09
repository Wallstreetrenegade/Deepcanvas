from __future__ import annotations

import copy

import pytest
from cryptography.fernet import Fernet

from jiuwenclaw import auth


def test_compatibility_credentials_are_user_scoped_and_identity_bound(monkeypatch: pytest.MonkeyPatch) -> None:
    settings: dict[str, dict] = {}
    cipher = Fernet(Fernet.generate_key())

    monkeypatch.setattr(auth, "_runtime_secret_cipher", lambda: cipher)
    monkeypatch.setattr(auth, "get_settings", lambda user_id=None: copy.deepcopy(settings.get(str(user_id), {})))

    def update(values: dict, user_id=None) -> dict:
        settings.setdefault(str(user_id), {}).update(copy.deepcopy(values))
        return copy.deepcopy(settings[str(user_id)])

    monkeypatch.setattr(auth, "update_settings", update)

    auth.update_agent_model_config({"model_provider": "openai", "model": "gpt-test", "api_base": "https://api.openai.com/v1", "api_key": "key-for-a"}, "user-a")
    auth.update_agent_model_config({"model_provider": "openai", "model": "gpt-test", "api_base": "https://api.openai.com/v1", "api_key": "key-for-b"}, "user-b")

    assert auth.get_agent_model_config("user-a")["api_key"] == "key-for-a"
    assert auth.get_agent_model_config("user-b")["api_key"] == "key-for-b"
    assert "key-for-a" not in settings["user-a"]["agent_model_config"]["api_key"]

    settings["user-b"]["agent_model_config"]["api_key"] = settings["user-a"]["agent_model_config"]["api_key"]
    with pytest.raises(auth.AuthError, match="does not belong"):
        auth.get_agent_model_config("user-b")


def test_managed_default_is_inherited_without_being_persisted(monkeypatch: pytest.MonkeyPatch) -> None:
    settings: dict[str, dict] = {}
    cipher = Fernet(Fernet.generate_key())
    monkeypatch.setattr(auth, "_runtime_secret_cipher", lambda: cipher)
    monkeypatch.setattr(auth, "get_settings", lambda user_id=None: copy.deepcopy(settings.get(str(user_id), {})))

    def update(values: dict, user_id=None) -> dict:
        settings.setdefault(str(user_id), {}).update(copy.deepcopy(values))
        return copy.deepcopy(settings[str(user_id)])

    monkeypatch.setattr(auth, "update_settings", update)
    monkeypatch.setenv("DEEPCANVAS_DEFAULT_OPENAI_API_KEY", "managed-secret")
    monkeypatch.setenv("DEEPCANVAS_DEFAULT_OPENAI_MODEL", "gpt-5.6-sol")

    inherited = auth.get_agent_model_config("user-a")
    assert inherited["model"] == "gpt-5.6-sol"
    assert inherited["api_key"] == "managed-secret"
    assert inherited["managed_default"] is True
    assert settings == {}

    auth.update_agent_model_config({
        "model_provider": "openai",
        "model": "personal-model",
        "api_base": "https://api.openai.com/v1",
        "api_key": "personal-secret",
    }, "user-a")
    assert "managed-secret" not in str(settings)
    assert auth.get_agent_model_config("user-a")["api_key"] == "personal-secret"
