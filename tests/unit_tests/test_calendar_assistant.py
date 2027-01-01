from __future__ import annotations

import json

import pytest

from jiuwenclaw import auth, google_calendar, team_up


@pytest.fixture()
def users(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(auth, "_db_path", lambda: tmp_path / "auth.db")
    first = auth.signup("first@example.com", "correct-horse-first", "First")["user"]
    second = auth.signup("second@example.com", "correct-horse-second", "Second")["user"]
    monkeypatch.setattr(google_calendar, "_access_token", lambda user_id: "access-token")
    return first, second


def test_suggest_slots_skips_conflicts_and_weekends(monkeypatch, users):
    first, _ = users
    monkeypatch.setattr(google_calendar, "_raw_events", lambda *args, **kwargs: [{
        "id": "busy", "summary": "Busy", "status": "confirmed",
        "start": {"dateTime": "2026-12-04T09:30:00-06:00"},
        "end": {"dateTime": "2026-12-04T10:30:00-06:00"},
    }])
    context = auth.set_current_user(first)
    try:
        result = google_calendar.suggest_open_slots({
            "startDate": "2026-12-04", "endDate": "2026-12-07", "durationMinutes": 30,
            "timeZone": "America/Chicago", "workdayStart": "09:00", "workdayEnd": "11:00", "maxResults": 6,
        })
    finally:
        auth.reset_current_user(context)
    assert [slot["startTime"] for slot in result["slots"][:2]] == ["09:00", "10:30"]
    assert all(slot["date"] not in {"2026-12-05", "2026-12-06"} for slot in result["slots"])


def test_calendar_range_normalizes_date_only_values_for_google():
    time_min, time_max = google_calendar._normalize_calendar_range(
        "2026-12-18", "2026-12-18"
    )

    assert time_min == "2026-12-18T06:00:00Z"
    assert time_max == "2026-12-19T06:00:00Z"


def test_calendar_range_adds_default_timezone_to_naive_datetimes():
    time_min, time_max = google_calendar._normalize_calendar_range(
        "2026-12-18T09:00:00", "2026-12-18T10:30:00"
    )

    assert time_min == "2026-12-18T15:00:00Z"
    assert time_max == "2026-12-18T16:30:00Z"


def test_calendar_range_rejects_backwards_ranges():
    with pytest.raises(ValueError, match="later than"):
        google_calendar._normalize_calendar_range(
            "2026-12-18T11:00:00-06:00", "2026-12-18T10:00:00-06:00"
        )


def test_public_google_event_id_routes_to_owning_connection():
    assert google_calendar._routed_event_id("google_connection-1:event-1") == (
        "connection-1",
        "event-1",
    )
    assert google_calendar._routed_event_id("connection-1:event-1") == (
        "connection-1",
        "event-1",
    )


def test_event_item_exposes_recurring_series_id():
    item = google_calendar._event_item(
        {
            "id": "instance-1",
            "recurringEventId": "series-1",
            "summary": "Daily review",
            "start": {"dateTime": "2026-12-18T09:00:00-06:00"},
            "end": {"dateTime": "2026-12-18T09:30:00-06:00"},
            "_deepcanvas_connection_id": "connection-1",
        }
    )

    assert item is not None
    assert item["googleEventId"] == "connection-1:instance-1"
    assert item["googleRecurringEventId"] == "connection-1:series-1"
    assert item["isRecurring"] is True


def test_calendar_change_confirmation_is_user_scoped_and_one_time(monkeypatch, users):
    first, second = users
    calls = []

    def fake_request(url, **kwargs):
        return {"id": "event-1", "summary": "Customer call", "start": {"dateTime": "2026-12-04T09:00:00-06:00"},
                "end": {"dateTime": "2026-12-04T09:30:00-06:00"}}

    def fake_json(url, token, payload, method="POST"):
        calls.append((method, url, payload))
        return {"id": "event-1", "summary": "Customer call", "start": payload["start"], "end": payload["end"]}

    monkeypatch.setattr(google_calendar, "_request", fake_request)
    monkeypatch.setattr(google_calendar, "_json_request", fake_json)
    monkeypatch.setattr(google_calendar, "_raw_events", lambda *args, **kwargs: [])
    monkeypatch.setattr(google_calendar, "_sync_changed_event", lambda *args: None)
    first_context = auth.set_current_user(first)
    proposal = google_calendar.propose_event_change({
        "eventId": "event-1", "action": "reschedule", "date": "2026-12-04", "allDay": False,
        "startTime": "10:00", "endTime": "10:30", "timeZone": "America/Chicago",
    })
    auth.reset_current_user(first_context)

    second_context = auth.set_current_user(second)
    with pytest.raises(ValueError):
        google_calendar.confirm_event_change(proposal["confirmationToken"])
    auth.reset_current_user(second_context)

    first_context = auth.set_current_user(first)
    result = google_calendar.confirm_event_change(proposal["confirmationToken"])
    assert result["rescheduled"] is True
    with pytest.raises(ValueError):
        google_calendar.confirm_event_change(proposal["confirmationToken"])
    auth.reset_current_user(first_context)
    assert calls[0][0] == "PATCH"


def test_create_event_blocks_conflicts_without_explicit_override(monkeypatch, users):
    first, _ = users
    monkeypatch.setattr(google_calendar, "check_availability", lambda params: {
        "available": False, "conflicts": [{"googleEventId": "existing", "title": "Existing meeting"}],
    })
    context = auth.set_current_user(first)
    try:
        result = google_calendar.create_event({
            "title": "New meeting", "date": "2026-12-04", "allDay": False,
            "startTime": "09:00", "endTime": "09:30", "timeZone": "America/Chicago",
            "checkConflicts": True,
        })
    finally:
        auth.reset_current_user(context)
    assert result["ok"] is False
    assert result["conflictDetected"] is True


def test_configured_team_calendar_is_shared_without_sharing_gmail(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(auth, "_db_path", lambda: tmp_path / "auth.db")
    owner = auth.signup("owner@example.com", "correct-horse-owner", "Owner")["user"]
    duplicate = auth.signup("duplicate@example.com", "correct-horse-duplicate", "Duplicate")["user"]
    teammate = auth.signup("teammate@example.com", "correct-horse-teammate", "Teammate")["user"]
    outsider = auth.signup("outsider@example.com", "correct-horse-outsider", "Outsider")["user"]

    with auth._connection() as con:  # noqa: SLF001
        team_up._ensure_schema(con)  # noqa: SLF001
        google_calendar._schema(con)  # noqa: SLF001
        team_id = str(con.execute(
            "SELECT team_id FROM team_members WHERE user_id=? ORDER BY joined_at LIMIT 1",
            (owner["id"],),
        ).fetchone()["team_id"])
        now = 1_700_000_000
        for user in (duplicate, teammate):
            con.execute(
                "INSERT OR IGNORE INTO team_members(team_id,user_id,role,joined_at) VALUES(?,?,?,?)",
                (team_id, user["id"], "member", now),
            )
        con.execute(
            """INSERT INTO google_calendar_connections
               (id,user_id,access_token,refresh_token,expires_at,email,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            ("owner-calendar", owner["id"], "encrypted", "encrypted", now + 7200,
             "support@kairostechnologylabs.com", now, now),
        )
        con.execute(
            """INSERT INTO google_calendar_connections
               (id,user_id,access_token,refresh_token,expires_at,email,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            ("owner-calendar-two", owner["id"], "encrypted", "encrypted", now + 7200,
             "support@theaielite.com", now + 1, now + 1),
        )
        con.execute(
            """INSERT INTO google_calendar_connections
               (id,user_id,access_token,refresh_token,expires_at,email,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            ("duplicate-calendar", duplicate["id"], "encrypted", "encrypted", now + 7200,
             "support@kairostechnologylabs.com", now - 100, now),
        )
        con.commit()

    monkeypatch.setenv("GOOGLE_TEAM_SHARED_CALENDARS_JSON", json.dumps({
        team_id: ["support@kairostechnologylabs.com", "support@theaielite.com"],
    }))
    token_calls = []
    monkeypatch.setattr(
        google_calendar,
        "_access_token",
        lambda user_id, connection_id=None: token_calls.append((user_id, connection_id)) or "team-token",
    )

    context = auth.set_current_user(teammate)
    try:
        state = google_calendar.connection_state()
        assert state["connected"] is False
        assert state["calendarConnected"] is True
        assert state["calendarAccountCount"] == 2
        assert len(state["sharedCalendars"]) == 2
        shared = next(
            account for account in state["sharedCalendars"]
            if account["email"] == "support@kairostechnologylabs.com"
        )
        assert shared["teamName"]
        assert {key: shared[key] for key in shared if key != "teamName"} == {
            "id": "owner-calendar", "email": "support@kairostechnologylabs.com",
            "connectedAt": now, "updatedAt": now, "isShared": True,
            "canDisconnect": False, "teamId": team_id,
        }
        assert google_calendar._calendar_connection_id(  # noqa: SLF001
            teammate["id"], "support@kairostechnologylabs.com"
        ) == "owner-calendar"
        assert google_calendar._calendar_access_token(teammate["id"], "owner-calendar") == "team-token"  # noqa: SLF001
        assert token_calls == [(owner["id"], "owner-calendar")]
        assert google_calendar._gmail_accounts(teammate["id"]) == []  # noqa: SLF001
        with pytest.raises(auth.AuthError, match="permanent team calendar"):
            google_calendar.disconnect_account("owner-calendar")
        with pytest.raises(auth.AuthError, match="permanent team calendar"):
            google_calendar.disconnect_account("owner-calendar-two")
    finally:
        auth.reset_current_user(context)

    context = auth.set_current_user(owner)
    try:
        with pytest.raises(auth.AuthError, match="permanent team calendar"):
            google_calendar.disconnect_account("owner-calendar")
    finally:
        auth.reset_current_user(context)

    context = auth.set_current_user(outsider)
    try:
        state = google_calendar.connection_state()
        assert state["calendarConnected"] is False
        assert state["sharedCalendars"] == []
        with pytest.raises(auth.AuthError, match="not available"):
            google_calendar._calendar_access_token(outsider["id"], "owner-calendar")  # noqa: SLF001
    finally:
        auth.reset_current_user(context)
