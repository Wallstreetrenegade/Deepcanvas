from __future__ import annotations

import pytest

from jiuwenclaw import auth, google_calendar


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
