from __future__ import annotations

from jiuwenclaw import agent_memory, auth, slim_chat


def _setup(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr(auth, "_db_path", lambda: tmp_path / "auth.db")
    first = auth.signup("first@example.com", "correct-horse-first", "First")["user"]
    second = auth.signup("second@example.com", "correct-horse-second", "Second")["user"]
    return first, second


def test_memory_is_retrieved_across_sessions_and_isolated(monkeypatch, tmp_path):
    first, second = _setup(monkeypatch, tmp_path)
    slim_chat.create_session(first["id"], "chat_old")
    slim_chat.append_message(first["id"], "chat_old", "user", "The Orion launch uses teal packaging and begins Friday.")
    agent_memory.save_consolidation(first["id"], "chat_old", {
        "summary": "Planning the Orion launch with teal packaging.",
        "memories": [{"kind": "project", "content": "Orion uses teal packaging.", "confidence": 96}],
    })
    context = agent_memory.build_context(first["id"], "chat_new", "What color is the Orion packaging?")
    assert "teal packaging" in context
    assert agent_memory.build_context(second["id"], "chat_other", "Orion packaging") == ""


def test_sensitive_values_are_not_saved(monkeypatch, tmp_path):
    first, _ = _setup(monkeypatch, tmp_path)
    slim_chat.create_session(first["id"], "chat_secret")
    agent_memory.save_consolidation(first["id"], "chat_secret", {
        "summary": "User configured credentials.",
        "memories": [
            {"kind": "preference", "content": "API key: sk-should-never-save", "confidence": 100},
            {"kind": "preference", "content": "User prefers concise updates.", "confidence": 90},
        ],
    })
    memories = agent_memory.list_memories(first["id"])
    assert len(memories) == 1
    assert memories[0]["content"] == "User prefers concise updates."


def test_chat_context_uses_latest_messages_in_chronological_order(monkeypatch, tmp_path):
    first, _ = _setup(monkeypatch, tmp_path)
    slim_chat.create_session(first["id"], "chat_long")
    for index in range(6):
        slim_chat.append_message(first["id"], "chat_long", "user", f"message {index}")
    recent = slim_chat.messages(first["id"], "chat_long", 3)
    assert [item["content"] for item in recent] == ["message 3", "message 4", "message 5"]
