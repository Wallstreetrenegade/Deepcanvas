from jiuwenclaw import communications


def test_ringcentral_caller_ids_prefer_direct_line(monkeypatch):
    responses = {
        "account": {"records": [{
            "phoneNumber": "+15120000000", "usageType": "MainCompanyNumber", "type": "VoiceFax",
        }]},
        "extension": {"records": [{
            "phoneNumber": "+15121111111", "usageType": "DirectNumber", "type": "VoiceFax",
            "features": ["CallerId"],
        }]},
    }

    monkeypatch.setattr(communications, "_require_ringcentral_config", lambda: {"server": "https://example.test"})
    monkeypatch.setattr(
        communications,
        "_ringcentral_request",
        lambda url, **_kwargs: responses["extension" if "/extension/" in url else "account"],
    )

    choices = communications._ringcentral_caller_ids_for_token("token")

    assert [item["phoneNumber"] for item in choices] == ["+15121111111", "+15120000000"]
    assert communications._ringcentral_default_caller_id(choices) == "+15121111111"


def test_ringcentral_default_falls_back_when_no_choices():
    assert communications._ringcentral_default_caller_id([], "+15122222222") == "+15122222222"
