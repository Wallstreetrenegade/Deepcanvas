"""Regression coverage for collaborative CRM configuration deletion."""

from jiuwenclaw.pi_agent import state


def _lead(updated_at: str, stage: str = "new") -> dict[str, object]:
    return {
        "id": "lead_1",
        "name": "Example Lead",
        "stage": stage,
        "updatedAt": updated_at,
        "notes": [],
    }


def test_stale_lead_edit_cannot_restore_deleted_crm_configuration() -> None:
    current = {
        "schemaVersion": 15,
        "configUpdatedAt": "2026-12-31T20:00:00.000Z",
        "columns": [{"key": "name", "label": "Name", "kind": "core", "visible": True}],
        "stageOptions": ["new", "sold"],
        "stageColors": {"new": "#0d9488", "sold": "#16a34a"},
        "sourceOptions": ["Website"],
        "leads": [_lead("2026-12-31T19:00:00.000Z")],
    }
    stale = {
        "schemaVersion": 14,
        "configUpdatedAt": "2026-12-31T18:00:00.000Z",
        "columns": [
            {"key": "name", "label": "Name", "kind": "core", "visible": True},
            {"key": "custom_junk", "label": "Junk", "kind": "custom", "visible": True},
        ],
        "stageOptions": ["new", "sold", "deleted stage"],
        "stageColors": {"new": "#0d9488", "sold": "#16a34a", "deleted stage": "#dc2626"},
        "sourceOptions": ["Website", "Deleted source"],
        "leads": [_lead("2026-12-31T21:00:00.000Z", "sold")],
    }

    merged = state._merge_crm_snapshots(current, stale)  # noqa: SLF001

    assert merged["leads"][0]["stage"] == "sold"
    assert merged["columns"] == current["columns"]
    assert merged["stageOptions"] == ["new", "sold"]
    assert merged["sourceOptions"] == ["Website"]
    assert merged["configUpdatedAt"] == current["configUpdatedAt"]
    assert merged["schemaVersion"] == 15


def test_newer_crm_configuration_replaces_older_catalog() -> None:
    current = {
        "schemaVersion": 14,
        "configUpdatedAt": "2026-12-31T18:00:00.000Z",
        "columns": [
            {"key": "name", "label": "Name", "kind": "core", "visible": True},
            {"key": "custom_junk", "label": "Junk", "kind": "custom", "visible": True},
        ],
        "stageOptions": ["new", "deleted stage"],
        "stageColors": {"new": "#0d9488", "deleted stage": "#dc2626"},
        "sourceOptions": ["Website", "Deleted source"],
        "leads": [_lead("2026-12-31T19:00:00.000Z")],
    }
    cleaned = {
        "schemaVersion": 15,
        "configUpdatedAt": "2026-12-31T20:00:00.000Z",
        "columns": [{"key": "name", "label": "Name", "kind": "core", "visible": True}],
        "stageOptions": ["new"],
        "stageColors": {"new": "#0d9488"},
        "sourceOptions": ["Website"],
        "leads": [_lead("2026-12-31T19:00:00.000Z")],
    }

    merged = state._merge_crm_snapshots(current, cleaned)  # noqa: SLF001

    assert merged["columns"] == cleaned["columns"]
    assert merged["stageOptions"] == ["new"]
    assert merged["sourceOptions"] == ["Website"]
    assert merged["configUpdatedAt"] == cleaned["configUpdatedAt"]
    assert merged["schemaVersion"] == 15


def test_legacy_snapshot_without_config_timestamp_cannot_override_new_config() -> None:
    current = {
        "schemaVersion": 15,
        "configUpdatedAt": "2026-12-31T20:00:00.000Z",
        "columns": [{"key": "name", "label": "Name", "kind": "core", "visible": True}],
        "stageOptions": ["new"],
        "stageColors": {"new": "#0d9488"},
        "sourceOptions": ["Website"],
        "leads": [_lead("2026-12-31T19:00:00.000Z")],
    }
    legacy = {
        "schemaVersion": 14,
        "columns": [{"key": "custom_junk", "label": "Junk", "kind": "custom", "visible": True}],
        "stageOptions": ["new", "deleted stage"],
        "stageColors": {"new": "#0d9488", "deleted stage": "#dc2626"},
        "sourceOptions": ["Website", "Deleted source"],
        "leads": [_lead("2026-12-31T21:00:00.000Z")],
    }

    merged = state._merge_crm_snapshots(current, legacy)  # noqa: SLF001

    assert merged["columns"] == current["columns"]
    assert merged["stageOptions"] == ["new"]
    assert merged["sourceOptions"] == ["Website"]


if __name__ == "__main__":
    tests = [
        test_stale_lead_edit_cannot_restore_deleted_crm_configuration,
        test_newer_crm_configuration_replaces_older_catalog,
        test_legacy_snapshot_without_config_timestamp_cannot_override_new_config,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"RESULT {len(tests)} passed")
