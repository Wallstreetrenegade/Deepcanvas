from jiuwenclaw import communications
from jiuwenclaw.pi_agent import state


def test_called_lead_new_badge_cannot_be_resurrected():
    current = {
        "leads": [{"id": "lead-1", "isNew": False, "lastContactAt": "2026-12-03", "updatedAt": "2026-12-03T12:00:00Z"}]
    }
    stale = {
        "leads": [{"id": "lead-1", "isNew": True, "lastContactAt": "", "updatedAt": "2026-12-03T11:00:00Z"}]
    }

    merged = state._merge_crm_snapshots(current, stale)  # noqa: SLF001

    assert merged["leads"][0]["isNew"] is False
    assert merged["leads"][0]["lastContactAt"] == "2026-12-03"


def test_call_boundary_clears_new_badge_and_sets_contact_date(monkeypatch):
    payload = {"leads": [{"id": "lead-1", "isNew": True, "lastContactAt": "", "updatedAt": "old"}]}
    saved = []
    monkeypatch.setattr(state, "load_feature", lambda feature, default: payload)
    monkeypatch.setattr(state, "save_feature", lambda feature, value: saved.append((feature, value)))

    communications._mark_crm_lead_called("lead-1")  # noqa: SLF001

    lead = payload["leads"][0]
    assert lead["isNew"] is False
    assert len(lead["lastContactAt"]) == 10
    assert saved and saved[0][0] == "crm"


def test_duplicate_lead_ids_are_collapsed_during_snapshot_merge():
    current = {
        "leads": [
            {"id": "lead-george", "email": "old@example.com", "updatedAt": "2026-12-01T10:00:00Z"},
            {"id": "lead-george", "email": "new@example.com", "updatedAt": "2026-12-01T11:00:00Z"},
        ]
    }
    incoming = {
        "leads": [
            {"id": "lead-george", "email": "old@example.com", "updatedAt": "2026-12-01T10:00:00Z"},
            {"id": "lead-george", "email": "new@example.com", "updatedAt": "2026-12-01T11:00:00Z"},
        ]
    }

    merged = state._merge_crm_snapshots(current, incoming)  # noqa: SLF001

    assert len(merged["leads"]) == 1
    assert merged["leads"][0]["email"] == "new@example.com"


def test_concurrent_lead_edit_cannot_discard_existing_notes():
    current = {
        "leads": [{
            "id": "lead-1",
            "stage": "new",
            "updatedAt": "2026-12-17T20:22:00Z",
            "notes": [{"id": "note-1", "body": "Appointment notes", "createdAt": "2026-12-17T20:22:00Z"}],
        }]
    }
    newer_stage_edit = {
        "leads": [{
            "id": "lead-1",
            "stage": "follow-up",
            "updatedAt": "2026-12-17T20:23:00Z",
            "notes": [],
        }]
    }

    merged = state._merge_crm_snapshots(current, newer_stage_edit)  # noqa: SLF001

    assert merged["leads"][0]["stage"] == "follow-up"
    assert merged["leads"][0]["notes"] == current["leads"][0]["notes"]
