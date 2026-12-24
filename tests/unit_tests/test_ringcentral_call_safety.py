import sqlite3
import urllib.parse

import pytest

from jiuwenclaw import auth, communications


def test_ringcentral_caller_ids_prefer_direct_line(monkeypatch):
    responses = {
        "account": {"records": [{
            "phoneNumber": "+15120000000", "usageType": "MainCompanyNumber", "type": "VoiceFax",
        }]},
        "extension": {"records": [{
            "phoneNumber": "+15121111111", "usageType": "DirectNumber", "type": "VoiceFax",
            "features": ["CallerId"],
        }]},
    }

    monkeypatch.setattr(communications, "_require_ringcentral_config", lambda: {"server": "https://example.test"})
    monkeypatch.setattr(
        communications,
        "_ringcentral_request",
        lambda url, **_kwargs: responses["extension" if "/extension/" in url else "account"],
    )

    choices = communications._ringcentral_caller_ids_for_token("token")

    assert [item["phoneNumber"] for item in choices] == ["+15121111111", "+15120000000"]
    assert communications._ringcentral_default_caller_id(choices) == "+15121111111"


def test_ringcentral_default_falls_back_when_no_choices():
    assert communications._ringcentral_default_caller_id([], "+15122222222") == "+15122222222"


def test_expired_ringcentral_refresh_token_is_removed_once_and_requires_reconnect(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(
        """
        CREATE TABLE ringcentral_connections (
            user_id TEXT PRIMARY KEY, access_token TEXT, refresh_token TEXT,
            expires_at INTEGER, account_id TEXT, extension_id TEXT,
            extension_name TEXT, phone_number TEXT, created_at INTEGER,
            updated_at INTEGER
        );
        INSERT INTO ringcentral_connections VALUES
            ('user-103', 'access', 'refresh', 1, 'account', 'extension-103',
             'Line 103', '+15125414073', 1, 1);
        """
    )
    monkeypatch.setattr(
        communications,
        "_ringcentral_config",
        lambda: {
            "server": "https://example.test",
            "client_id": "client",
            "client_secret": "secret",
            "redirect_uri": "https://example.test/callback",
            "encryption_key": "key",
            "shared_user_id": "",
            "shared_team_ids": "",
        },
    )
    monkeypatch.setattr(communications, "_decrypt_token", lambda value: value)
    monkeypatch.setattr(communications, "_now", lambda: 1000)

    def expired_refresh(*_args, **_kwargs):
        raise auth.AuthError("RingCentral: Token is expired", "RINGCENTRAL_REQUEST_FAILED")

    monkeypatch.setattr(communications, "_ringcentral_request", expired_refresh)

    with pytest.raises(auth.AuthError) as error:
        communications._ringcentral_access(con, "user-103")

    assert error.value.code == "RINGCENTRAL_RECONNECT_REQUIRED"
    assert con.execute(
        "SELECT 1 FROM ringcentral_connections WHERE user_id = 'user-103'"
    ).fetchone() is None


def test_ringcentral_authorization_prefills_assigned_direct_number(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    communications._ensure_schema(con)
    con.execute(
        """INSERT INTO ringcentral_team_lines
           (team_id, connection_user_id, extension_id, extension_name, phone_number,
            sort_order, created_at, updated_at)
           VALUES ('shared-team', 'user-104', 'extension-104', 'Line 104',
                   '+15125596335', 4, 1, 1)"""
    )
    con.commit()
    monkeypatch.setattr(auth, "require_current_user", lambda: {"id": "user-104"})
    monkeypatch.setattr(auth, "_connection", lambda: con)
    monkeypatch.setattr(
        communications,
        "_require_ringcentral_config",
        lambda: {
            "server": "https://example.test",
            "client_id": "client",
            "client_secret": "secret",
            "redirect_uri": "https://deepcanvas.example/callback",
            "encryption_key": "key",
        },
    )

    result = communications.create_ringcentral_authorization()
    query = urllib.parse.parse_qs(urllib.parse.urlparse(result["authorizationUrl"]).query)

    assert query["login_hint"] == ["+15125596335"]
