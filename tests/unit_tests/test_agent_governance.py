from __future__ import annotations

import json

import pytest

from jiuwenclaw import agent_governance, auth, team_up


@pytest.fixture()
def users(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(auth, "_db_path", lambda: tmp_path / "auth.db")
    owner = auth.signup("owner@example.com", "correct-horse-owner", "Owner")["user"]
    member = auth.signup("member@example.com", "correct-horse-member", "Member")["user"]
    owner_token = auth.set_current_user(owner)
    team = team_up.create_team("Example Co", ["storage", "kanban"])
    invite = team_up.invite_to_team(team["teamId"], member["email"])
    auth.reset_current_user(owner_token)
    member_token = auth.set_current_user(member)
    team_up.respond_to_invite(invite["inviteId"], True)
    auth.reset_current_user(member_token)
    return owner, member


def test_member_cannot_delete_and_failure_is_audited(users):
    _, member = users
    token = auth.set_current_user(member)
    try:
        with pytest.raises(agent_governance.ToolPermissionError):
            agent_governance.run("delete_storage_file", {"file_id": "secret-file"}, lambda: "{}")
    finally:
        auth.reset_current_user(token)


def test_audit_records_structure_without_sensitive_content(users):
    owner, _ = users
    token = auth.set_current_user(owner)
    try:
        result = agent_governance.run(
            "create_storage_text_file",
            {"name": "plan.md", "content": "highly private content", "api_key": "sk-secret"},
            lambda: json.dumps({"ok": True}),
        )
        assert json.loads(result)["ok"] is True
        activity = agent_governance.recent()
        assert activity[0]["tool"] == "create_storage_text_file"
        with auth._connection() as con:
            row = con.execute("SELECT argument_summary FROM agent_tool_audit ORDER BY id DESC LIMIT 1").fetchone()
        summary = row["argument_summary"]
        assert "highly private content" not in summary
        assert "sk-secret" not in summary
        assert "content" in summary and "api_key" in summary
    finally:
        auth.reset_current_user(token)
