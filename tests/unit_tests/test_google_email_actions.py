from __future__ import annotations

import pytest

from jiuwenclaw import auth, google_calendar
from jiuwenclaw.pi_agent import storage


def _users(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(auth, "_db_path", lambda: tmp_path / "auth.db")
    first = auth.signup("first@example.com", "correct-horse-first", "First")["user"]
    second = auth.signup("second@example.com", "correct-horse-second", "Second")["user"]
    monkeypatch.setattr(google_calendar, "_require_email_compose", lambda user_id, connection_id=None: "access-token")
    monkeypatch.setattr(storage, "agent_get_attachment", lambda file_id: {
        "id": file_id, "name": "proposal.txt", "mimeType": "text/plain", "content": b"proposal",
    })
    calls = []

    def fake_request(url, token, payload, method="POST"):
        calls.append((url, payload))
        return {"id": "draft_1"} if url.endswith("/drafts") else {"id": "sent_1", "threadId": "thread_1"}

    monkeypatch.setattr(google_calendar, "_json_request", fake_request)
    return first, second, calls


def test_email_requires_later_user_scoped_confirmation(monkeypatch, tmp_path):
    first, second, calls = _users(monkeypatch, tmp_path)
    first_context = auth.set_current_user(first)
    draft = google_calendar.create_email_draft({
        "to": "customer@example.com", "subject": "Proposal", "body": "Please review.",
        "attachment_ids": ["file_1"],
    })
    auth.reset_current_user(first_context)
    assert draft["confirmationRequired"] is True
    assert draft["preview"]["attachments"] == ["proposal.txt"]

    second_context = auth.set_current_user(second)
    with pytest.raises(ValueError):
        google_calendar.confirm_email_send(draft["confirmationToken"])
    auth.reset_current_user(second_context)

    first_context = auth.set_current_user(first)
    sent = google_calendar.confirm_email_send(draft["confirmationToken"])
    assert sent["sent"] is True
    with pytest.raises(ValueError):
        google_calendar.confirm_email_send(draft["confirmationToken"])
    auth.reset_current_user(first_context)
    assert len(calls) == 2
