from jiuwenclaw.leads_panel_sync import _merge_rows


def test_leads_panel_maps_only_existing_visible_crm_fields_and_preserves_stage():
    existing = {
        "id": "lead_existing", "name": "Old Name", "leadName": "Old Source", "email": "old@example.com",
        "phone": "5125551111", "stage": "qualified", "owner": "Justin", "notes": [{"text": "keep"}],
        "lastContactAt": "2026-12-10T00:00:00Z", "customFields": {"leads_panel_id": "42"},
    }
    payload = {"leads": [existing]}
    rows = [
        {"ID": "42", "First Name": "Jane", "Last Name": "Doe", "Email": "JANE@EXAMPLE.COM",
         "Phone": "+1 (512) 555-2222", "Source": "Web Form", "Created At": "2026-12-01T12:00:00Z",
         "Unwanted Field": "must not import"},
        {"ID": "43", "First Name": "John", "Last Name": "Smith", "Email": "john@example.com",
         "Phone": "512-555-3333", "Campaign": "AI Systems", "Created Time": "2026-12-02T12:00:00Z",
         "Secret Extra": "ignored"},
    ]
    stats = _merge_rows(payload, rows, "2026-12-11T12:00:00.000Z")
    assert stats == {"rows": 2, "added": 1, "updated": 1, "duplicates": 0, "invalid": 0}
    assert existing["name"] == "Jane Doe"
    assert existing["stage"] == "qualified"
    assert existing["owner"] == "Justin"
    assert existing["notes"] == [{"text": "keep"}]
    created = payload["leads"][0]
    assert created["name"] == "John Smith"
    assert created["leadName"] == "AI Systems"
    assert created["email"] == "john@example.com"
    assert created["phone"] == "5125553333"
    assert created["stage"] == "new"
    assert created["createdAt"] == "2026-12-02T12:00:00.000Z"
    assert "Secret Extra" not in created["customFields"]
