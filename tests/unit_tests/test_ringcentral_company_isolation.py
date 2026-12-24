import sqlite3

from jiuwenclaw import auth, communications


def test_shared_ringcentral_connection_is_limited_to_owners_company(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(
        """
        CREATE TABLE team_members (team_id TEXT, user_id TEXT);
        INSERT INTO team_members VALUES ('company-one', 'shared-owner');
        INSERT INTO team_members VALUES ('company-one', 'company-one-member');
        INSERT INTO team_members VALUES ('company-two', 'other-company-member');
        """
    )
    monkeypatch.setattr(
        communications,
        "_ringcentral_config",
        lambda: {"shared_user_id": "shared-owner"},
    )

    assert communications._ringcentral_owner_id(con, "company-one-member") == "shared-owner"
    assert communications._ringcentral_owner_id(con, "other-company-member") == "other-company-member"


def test_managed_ringcentral_lines_are_limited_to_their_company():
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(
        """
        CREATE TABLE team_members (team_id TEXT, user_id TEXT);
        CREATE TABLE ringcentral_connections (
            user_id TEXT PRIMARY KEY, access_token TEXT, refresh_token TEXT,
            expires_at INTEGER, account_id TEXT, created_at INTEGER
        );
        CREATE TABLE ringcentral_team_lines (
            team_id TEXT, connection_user_id TEXT, extension_id TEXT,
            extension_name TEXT, phone_number TEXT, sort_order INTEGER
        );
        INSERT INTO team_members VALUES ('premium', 'premium-member');
        INSERT INTO team_members VALUES ('other', 'other-member');
        INSERT INTO ringcentral_connections VALUES
            ('line-owner-102', 'a', 'r', 1, 'account', 1),
            ('line-owner-103', 'a', 'r', 1, 'account', 1);
        INSERT INTO ringcentral_team_lines VALUES
            ('premium', 'line-owner-102', '102-id', 'Employee 1', '+15125002785', 1),
            ('premium', 'line-owner-103', '103-id', 'Employee 2', '+15125414073', 2);
        """
    )

    premium = communications._ringcentral_team_lines(con, "premium-member")
    assert {row["phone_number"] for row in premium} == {"+15125002785", "+15125414073"}
    assert communications._ringcentral_team_lines(con, "other-member") == []


def test_approved_teams_share_all_managed_lines_without_exposing_them_to_other_teams(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(
        """
        CREATE TABLE team_members (team_id TEXT, user_id TEXT);
        CREATE TABLE ringcentral_connections (
            user_id TEXT PRIMARY KEY, access_token TEXT, refresh_token TEXT,
            expires_at INTEGER, account_id TEXT, created_at INTEGER
        );
        CREATE TABLE ringcentral_team_lines (
            team_id TEXT, connection_user_id TEXT, extension_id TEXT,
            extension_name TEXT, phone_number TEXT, sort_order INTEGER
        );
        INSERT INTO team_members VALUES
            ('team-original', 'original-member'),
            ('team-premium', 'premium-member'),
            ('team-other', 'other-member');
        INSERT INTO ringcentral_connections VALUES
            ('original-member', 'a', 'r', 1, 'account', 1),
            ('line-owner-101', 'a', 'r', 1, 'account', 1),
            ('line-owner-102', 'a', 'r', 1, 'account', 1),
            ('line-owner-103', 'a', 'r', 1, 'account', 1),
            ('line-owner-104', 'a', 'r', 1, 'account', 1);
        INSERT INTO ringcentral_team_lines VALUES
            ('team-original', 'line-owner-101', '101-id', 'Line 101', '+15124301235', 1),
            ('team-premium', 'line-owner-102', '102-id', 'Line 102', '+15125002785', 2),
            ('team-premium', 'line-owner-103', '103-id', 'Line 103', '+15125414073', 3),
            ('team-original', 'line-owner-104', '104-id', 'Line 104', '+15125596335', 4);
        """
    )
    monkeypatch.setattr(
        communications,
        "_ringcentral_config",
        lambda: {
            "shared_user_id": "",
            "shared_team_ids": "team-original, team-premium",
        },
    )

    expected = {"+15124301235", "+15125002785", "+15125414073", "+15125596335"}
    original = communications._ringcentral_team_lines(con, "original-member")
    premium = communications._ringcentral_team_lines(con, "premium-member")

    assert {row["phone_number"] for row in original} == expected
    assert {row["phone_number"] for row in premium} == expected
    assert communications._ringcentral_team_lines(con, "other-member") == []
    connection = communications._ringcentral_connection(con, "original-member")
    assert connection is not None
    assert connection["managed"] is True
    assert connection["personalConnected"] is True

    monkeypatch.setattr(auth, "require_current_user", lambda: {"id": "original-member"})
    monkeypatch.setattr(auth, "_connection", lambda: con)
    caller_ids = communications.ringcentral_caller_ids()
    assert {item["phoneNumber"] for item in caller_ids["callerIds"]} == expected
    assert caller_ids["defaultCallerId"] in expected


def test_shared_phone_pool_collapses_duplicate_team_assignments(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    con.executescript(
        """
        CREATE TABLE team_members (team_id TEXT, user_id TEXT);
        CREATE TABLE ringcentral_connections (
            user_id TEXT PRIMARY KEY, access_token TEXT, refresh_token TEXT,
            expires_at INTEGER, account_id TEXT, created_at INTEGER
        );
        CREATE TABLE ringcentral_team_lines (
            team_id TEXT, connection_user_id TEXT, extension_id TEXT,
            extension_name TEXT, phone_number TEXT, sort_order INTEGER
        );
        INSERT INTO team_members VALUES ('team-original', 'original-member');
        INSERT INTO ringcentral_connections VALUES ('line-owner', 'a', 'r', 1, 'account', 1);
        INSERT INTO ringcentral_team_lines VALUES
            ('team-original', 'line-owner', '101-id', 'Line 101', '+15124301235', 1),
            ('team-premium', 'line-owner', '101-id', 'Line 101', '+15124301235', 1);
        """
    )
    monkeypatch.setattr(
        communications,
        "_ringcentral_config",
        lambda: {"shared_user_id": "", "shared_team_ids": "team-original,team-premium"},
    )

    lines = communications._ringcentral_team_lines(con, "original-member")

    assert [row["phone_number"] for row in lines] == ["+15124301235"]
