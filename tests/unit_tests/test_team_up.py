from pathlib import Path
import base64

import pytest

from jiuwenclaw import auth, team_up
from jiuwenclaw.pi_agent import state as pi_state


def _use_workspace(monkeypatch, root: Path) -> None:
    monkeypatch.setattr(auth, "get_user_workspace_dir", lambda: root)
    monkeypatch.setattr(team_up, "get_user_workspace_dir", lambda: root)
    create_default = team_up._create_default_team  # noqa: SLF001

    def create_ungranted_default(con, user_id, display_name):
        team_id = create_default(con, user_id, display_name)
        # These legacy collaboration tests create their own explicitly granted
        # company. Keep signup's disposable personal shell from pre-claiming
        # every shareable feature before the test invitation is created.
        con.execute("DELETE FROM team_feature_grants WHERE team_id=?", (team_id,))
        return team_id

    monkeypatch.setattr(team_up, "_create_default_team", create_ungranted_default)


def test_team_invite_shares_selected_feature_only(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner_session = auth.signup("owner@example.com", "password123", "Owner")
    member_session = auth.signup("member@example.com", "password123", "Member")

    owner_token = auth.set_current_user(owner_session["user"])
    try:
        pi_state.save_feature("crm", {"leads": [{"name": "Shared lead"}]})
        pi_state.save_feature("kanban", {"cards": [{"title": "Private task"}]})
        invite = team_up.create_invite("member@example.com", ["crm"])
        assert team_up.shared_feature_dir("crm") is None
        assert team_up.shared_feature_dir("kanban") is None
        assert pi_state.load_feature("crm")["leads"][0]["name"] == "Shared lead"
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member_session["user"])
    try:
        assert team_up.shared_feature_dir("crm") is None
        team_up.respond_to_invite(invite["inviteId"], True)
        assert pi_state.load_feature("crm")["leads"][0]["name"] == "Shared lead"
        pi_state.save_feature("crm", {"leads": [{"name": "Member update"}]})
        pi_state.save_feature("kanban", {"cards": [{"title": "Member private"}]})
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner_session["user"])
    try:
        assert pi_state.load_feature("crm")["leads"][0]["name"] == "Member update"
        assert pi_state.load_feature("kanban")["cards"][0]["title"] == "Private task"
    finally:
        auth.reset_current_user(owner_token)


def test_team_chat_requires_membership(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    member = auth.signup("member@example.com", "password123", "Member")["user"]
    outsider = auth.signup("outsider@example.com", "password123", "Outsider")["user"]
    owner_token = auth.set_current_user(owner)
    try:
        invite = team_up.create_invite("member@example.com", ["crm"])
        first = team_up.send_message(invite["teamId"], "Ready when you are")
        assert first["body"] == "Ready when you are"
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member)
    try:
        team_up.respond_to_invite(invite["inviteId"], True)
        team_up.send_message(invite["teamId"], "I am in")
        messages = team_up.list_messages(invite["teamId"])["messages"]
        assert [message["body"] for message in messages] == ["Ready when you are", "I am in"]
        summary = next(
            item for item in team_up.list_conversation_summaries()["summaries"]
            if item["conversationType"] == "team" and item["conversationId"] == invite["teamId"]
        )
        assert summary["lastMessage"]["body"] == "I am in"
        assert summary["unreadCount"] == 1
    finally:
        auth.reset_current_user(member_token)

    outsider_token = auth.set_current_user(outsider)
    try:
        with pytest.raises(auth.AuthError):
            team_up.list_messages(invite["teamId"])
        with pytest.raises(auth.AuthError):
            team_up.update_conversation_preferences("team", invite["teamId"], pinned=True)
        with pytest.raises(auth.AuthError):
            team_up.clear_conversation_for_user("team", invite["teamId"])
        assert all(
            item["conversationId"] != invite["teamId"]
            for item in team_up.list_conversation_summaries()["summaries"]
        )
    finally:
        auth.reset_current_user(outsider_token)


def test_declined_invite_releases_feature_for_another_invite(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    first_member = auth.signup("first@example.com", "password123", "First")["user"]
    auth.signup("second@example.com", "password123", "Second")

    owner_token = auth.set_current_user(owner)
    try:
        invite = team_up.create_invite("first@example.com", ["crm"])
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(first_member)
    try:
        team_up.respond_to_invite(invite["inviteId"], False)
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner)
    try:
        replacement = team_up.create_invite("second@example.com", ["crm"])
        assert replacement["features"] == ["crm"]
    finally:
        auth.reset_current_user(owner_token)


def test_team_and_private_chat_mutations_are_authorized(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    member = auth.signup("member@example.com", "password123", "Member")["user"]

    owner_token = auth.set_current_user(owner)
    try:
        invite = team_up.create_invite("member@example.com", ["crm"])
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member)
    try:
        team_up.respond_to_invite(invite["inviteId"], True)
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner)
    try:
        team_message = team_up.send_message(invite["teamId"], "team original")
        direct_message = team_up.send_direct_message(member["id"], "private original")
        team_up.update_message(invite["teamId"], team_message["id"], "team edited")
        team_up.update_direct_message(member["id"], direct_message["id"], "private edited")
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member)
    try:
        with pytest.raises(auth.AuthError):
            team_up.delete_message(invite["teamId"], team_message["id"])
        with pytest.raises(auth.AuthError):
            team_up.delete_direct_message(owner["id"], direct_message["id"])
        assert team_up.list_messages(invite["teamId"])["messages"][0]["body"] == "team edited"
        assert team_up.list_direct_messages(owner["id"])["messages"][0]["body"] == "private edited"
        assert team_up.clear_messages(invite["teamId"])["deletedCount"] == 1
        assert team_up.clear_direct_messages(owner["id"])["deletedCount"] == 1
        assert team_up.list_messages(invite["teamId"])["messages"] == []
        assert team_up.list_direct_messages(owner["id"])["messages"] == []
    finally:
        auth.reset_current_user(member_token)


def test_company_workspace_supports_multiple_members_without_cross_company_access(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    first = auth.signup("first@example.com", "password123", "First")["user"]
    second = auth.signup("second@example.com", "password123", "Second")["user"]
    outsider = auth.signup("outsider@example.com", "password123", "Outsider")["user"]

    owner_token = auth.set_current_user(owner)
    try:
        pi_state.save_feature("crm", {"leads": [{"name": "Company lead"}]})
        company = team_up.create_team("Company One", ["crm", "kanban"])
        first_invite = team_up.invite_to_team(company["teamId"], first["email"])
        second_invite = team_up.invite_to_team(company["teamId"], second["email"])
    finally:
        auth.reset_current_user(owner_token)

    first_token = auth.set_current_user(first)
    try:
        team_up.respond_to_invite(first_invite["inviteId"], True)
        assert pi_state.load_feature("crm")["leads"][0]["name"] == "Company lead"
        pi_state.save_feature("crm", {"leads": [{"name": "First member update"}]})
        team_up.send_message(company["teamId"], "Company-only message")
    finally:
        auth.reset_current_user(first_token)

    second_token = auth.set_current_user(second)
    try:
        team_up.respond_to_invite(second_invite["inviteId"], True)
        assert pi_state.load_feature("crm")["leads"][0]["name"] == "First member update"
        assert team_up.list_messages(company["teamId"])["messages"][0]["body"] == "Company-only message"
    finally:
        auth.reset_current_user(second_token)

    outsider_token = auth.set_current_user(outsider)
    try:
        with pytest.raises(auth.AuthError, match="not a member"):
            team_up.list_messages(company["teamId"])
        other = team_up.create_team("Company Two", ["crm"])
        assert other["teamId"] != company["teamId"]
        assert pi_state.load_feature("crm") == []
    finally:
        auth.reset_current_user(outsider_token)


def test_conversation_preferences_and_personal_clear_are_user_scoped(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    member = auth.signup("member@example.com", "password123", "Member")["user"]

    owner_token = auth.set_current_user(owner)
    try:
        invite = team_up.create_invite(member["email"], ["crm"])
    finally:
        auth.reset_current_user(owner_token)
    member_token = auth.set_current_user(member)
    try:
        team_up.respond_to_invite(invite["inviteId"], True)
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner)
    try:
        sent = team_up.send_message(invite["teamId"], "Visible history")
        owner_preferences = team_up.get_conversation_preferences("team", invite["teamId"])
        assert owner_preferences["pinned"] is False
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member)
    try:
        updated = team_up.update_conversation_preferences(
            "team", invite["teamId"], pinned=True, notifications_enabled=False,
        )
        assert updated["pinned"] is True
        assert updated["notificationsEnabled"] is False
        assert team_up.mark_conversation_read("team", invite["teamId"], sent["id"])["lastReadMessageId"] == sent["id"]
        state_preferences = team_up.get_state()["conversationPreferences"]
        member_team_preference = next(
            item for item in state_preferences
            if item["conversationType"] == "team" and item["conversationId"] == invite["teamId"]
        )
        assert member_team_preference["pinned"] is True
        assert member_team_preference["notificationsEnabled"] is False
        team_up.clear_conversation_for_user("team", invite["teamId"])
        assert team_up.list_messages(invite["teamId"])["messages"] == []
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner)
    try:
        assert team_up.get_conversation_preferences("team", invite["teamId"])["pinned"] is False
        assert team_up.list_messages(invite["teamId"])["messages"][0]["body"] == "Visible history"
    finally:
        auth.reset_current_user(owner_token)


def test_team_and_direct_attachments_require_conversation_access(monkeypatch, tmp_path):
    _use_workspace(monkeypatch, tmp_path)
    owner = auth.signup("owner@example.com", "password123", "Owner")["user"]
    member = auth.signup("member@example.com", "password123", "Member")["user"]
    outsider = auth.signup("outsider@example.com", "password123", "Outsider")["user"]
    content = b"verified team attachment"
    attachment = {
        "name": "report.txt",
        "mimeType": "text/plain",
        "dataUrl": "data:text/plain;base64," + base64.b64encode(content).decode("ascii"),
    }

    owner_token = auth.set_current_user(owner)
    try:
        invite = team_up.create_invite(member["email"], ["crm"])
    finally:
        auth.reset_current_user(owner_token)
    member_token = auth.set_current_user(member)
    try:
        team_up.respond_to_invite(invite["inviteId"], True)
    finally:
        auth.reset_current_user(member_token)

    owner_token = auth.set_current_user(owner)
    try:
        monkeypatch.setattr(team_up, "CHAT_ATTACHMENT_TOTAL_MAX_BYTES", len(content))
        with pytest.raises(auth.AuthError) as total_size_error:
            team_up.send_message(invite["teamId"], "Too many bytes", [attachment, attachment])
        assert total_size_error.value.code == "CHAT_ATTACHMENT_TOTAL_SIZE"
        monkeypatch.setattr(team_up, "CHAT_ATTACHMENT_TOTAL_MAX_BYTES", 32 * 1024 * 1024)
        team_message = team_up.send_message(invite["teamId"], "", [attachment])
        direct_message = team_up.send_direct_message(member["id"], "Private file", [attachment])
        assert team_message["attachments"][0]["name"] == "report.txt"
        assert direct_message["attachments"][0]["sizeBytes"] == len(content)
    finally:
        auth.reset_current_user(owner_token)

    member_token = auth.set_current_user(member)
    try:
        team_list = team_up.list_messages(invite["teamId"])["messages"]
        direct_list = team_up.list_direct_messages(owner["id"])["messages"]
        team_file = team_up.get_chat_attachment("team", team_list[0]["attachments"][0]["id"], invite["teamId"])
        direct_file = team_up.get_chat_attachment("direct", direct_list[0]["attachments"][0]["id"], owner["id"])
        assert base64.b64decode(team_file["file"]["dataUrl"].split(",", 1)[1]) == content
        assert base64.b64decode(direct_file["file"]["dataUrl"].split(",", 1)[1]) == content
        direct_summary = next(
            item for item in team_up.list_conversation_summaries()["summaries"]
            if item["conversationType"] == "direct" and item["conversationId"] == owner["id"]
        )
        assert direct_summary["unreadCount"] == 1
        assert direct_summary["lastMessage"]["hasAttachments"] is True
    finally:
        auth.reset_current_user(member_token)

    outsider_token = auth.set_current_user(outsider)
    try:
        with pytest.raises(auth.AuthError):
            team_up.get_chat_attachment("team", team_message["attachments"][0]["id"], invite["teamId"])
        with pytest.raises(auth.AuthError):
            team_up.get_chat_attachment("direct", direct_message["attachments"][0]["id"], member["id"])
    finally:
        auth.reset_current_user(outsider_token)

    owner_token = auth.set_current_user(owner)
    try:
        with auth._connection() as con:  # noqa: SLF001
            team_disk_name = con.execute(
                "SELECT disk_name FROM team_message_attachments WHERE message_id = ?",
                (team_message["id"],),
            ).fetchone()["disk_name"]
            direct_disk_name = con.execute(
                "SELECT disk_name FROM direct_message_attachments WHERE message_id = ?",
                (direct_message["id"],),
            ).fetchone()["disk_name"]
        team_path = team_up._chat_attachment_root("team", invite["teamId"]) / team_disk_name  # noqa: SLF001
        direct_path = (
            team_up._chat_attachment_root("direct", team_up._direct_scope_id(owner["id"], member["id"]))  # noqa: SLF001
            / direct_disk_name
        )
        assert team_path.is_file()
        assert direct_path.is_file()
        team_up.delete_message(invite["teamId"], team_message["id"])
        team_up.delete_direct_message(member["id"], direct_message["id"])
        assert not team_path.exists()
        assert not direct_path.exists()
    finally:
        auth.reset_current_user(owner_token)


