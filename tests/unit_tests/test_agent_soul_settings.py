from jiuwenclaw.app_web import _SpaStaticHandler


class FakeAuth:
    def __init__(self, soul=None):
        self.soul = soul

    def get_settings(self):
        return {"deepcanvas_agent_soul_v1": self.soul} if self.soul is not None else {}


def test_agent_soul_upgrades_legacy_settings():
    soul = _SpaStaticHandler._agent_soul(FakeAuth({
        "role": "Legacy role",
        "tone": "Legacy tone",
        "instructions": "Legacy instructions",
        "boundaries": "Legacy boundaries",
    }))
    assert soul["role"] == "Legacy role"
    assert soul["name"] == "Soul"
    assert soul["active"] is True
    assert soul["personality"]["proactivity"] == 80
    assert "calendar" in soul["capabilities"]


def test_agent_soul_clamps_personality_and_rejects_unknown_capabilities():
    soul = _SpaStaticHandler._agent_soul(FakeAuth({
        "name": "Ops",
        "roleFunction": "Operations Lead",
        "role": "Operate",
        "tone": "Direct",
        "instructions": "Be careful",
        "boundaries": "No secrets",
        "template": "operations",
        "personality": {"proactivity": 500, "detailFocus": -5, "creativity": "bad"},
        "capabilities": ["crm", "unknown"],
    }))
    assert soul["personality"]["proactivity"] == 100
    assert soul["personality"]["detailFocus"] == 0
    assert soul["personality"]["creativity"] == 50
    assert soul["capabilities"] == ["crm"]


def test_soul_capabilities_filter_runtime_tools():
    tools = _SpaStaticHandler._agent_tool_specs(FakeAuth({
        "capabilities": ["email", "integrations"],
    }))
    names = {tool["function"]["name"] for tool in tools}
    assert {"search_email", "read_email", "draft_email", "confirm_email_send", "web_search"} <= names
    assert "search_crm" not in names
    assert "list_calendar_events" not in names
