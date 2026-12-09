from __future__ import annotations

import pytest

from jiuwenclaw import auth


def test_signup_can_be_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEEPCANVAS_ALLOW_SIGNUPS", "false")

    with pytest.raises(auth.AuthError) as exc_info:
        auth.signup("blocked@example.com", "password123", "Blocked")

    assert exc_info.value.code == "SIGNUPS_DISABLED"


def test_application_admin_is_explicitly_allowlisted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEEPCANVAS_ADMIN_USER_IDS", "usr_owner, usr_backup")

    assert auth.is_admin({"id": "usr_owner"}) is True
    assert auth.is_admin({"id": "usr_member"}) is False
    assert auth.is_admin(None) is False


def test_require_admin_rejects_ordinary_user(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEEPCANVAS_ADMIN_USER_IDS", "usr_owner")

    with pytest.raises(auth.AuthError) as exc_info:
        auth.require_admin({"id": "usr_member"})

    assert exc_info.value.code == "ADMIN_REQUIRED"
