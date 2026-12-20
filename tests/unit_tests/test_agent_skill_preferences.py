from jiuwenclaw.app_web import _normalize_agent_preferences


def test_optional_and_custom_skills_are_normalized_for_runtime():
    value = _normalize_agent_preferences({
        "enabledSkills": ["website-analysis", "website-analysis", "inbox-management", "not-a-real-skill"],
        "customSkills": [{
            "id": "custom-renewals",
            "name": "Renewal review",
            "description": "Review customer renewals",
            "instructions": "Summarize risk and propose the next action.",
            "enabled": True,
        }],
    })

    assert value["enabledSkills"] == ["website-analysis", "inbox-management"]
    assert value["customSkills"] == [{
        "id": "custom-renewals",
        "name": "Renewal review",
        "description": "Review customer renewals",
        "instructions": "Summarize risk and propose the next action.",
        "enabled": True,
    }]


def test_invalid_skill_preference_shapes_are_rejected():
    try:
        _normalize_agent_preferences({"enabledSkills": "all", "customSkills": []})
    except ValueError as exc:
        assert "lists" in str(exc)
    else:
        raise AssertionError("Invalid skill preference shape was accepted")
