from jiuwenclaw.pi_agent import state


def test_newer_atomic_power_dialer_queue_survives_stale_snapshot() -> None:
    current = {
        "leads": [{"id": "lead-1", "phone": "+15125550101", "updatedAt": "2026-12-09T12:00:00Z"}],
        "powerDialerLeadIds": ["lead-1"],
        "powerDialerUpdatedAt": "2026-12-09T12:01:00Z",
    }
    stale = {
        "leads": [{"id": "lead-1", "phone": "+15125550101", "updatedAt": "2026-12-09T12:00:00Z"}],
        "powerDialerLeadIds": [],
    }

    merged = state._merge_crm_snapshots(current, stale)  # noqa: SLF001

    assert merged["powerDialerLeadIds"] == ["lead-1"]
    assert merged["powerDialerUpdatedAt"] == "2026-12-09T12:01:00Z"
