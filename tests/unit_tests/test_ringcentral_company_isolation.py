import sqlite3

from jiuwenclaw import communications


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
