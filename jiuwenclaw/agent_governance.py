"""Tenant-aware permissions and audit trail for Chappie's built-in tools."""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from typing import Any

from jiuwenclaw import auth


READ_TOOLS = frozenset({
    "search_crm", "crm_summary", "list_kanban_tasks", "web_search",
    "list_calendar_events", "search_email", "read_email", "list_storage_files",
    "check_calendar_availability", "suggest_calendar_slots",
    "read_storage_text_file", "browser_open", "browser_read", "browser_close",
})
WRITE_TOOLS = frozenset({
    "create_kanban_task", "update_kanban_task", "create_calendar_event",
    "create_storage_text_file", "update_storage_text_file", "browser_type",
    "browser_click", "create_pdf",
    "draft_email",
    "propose_calendar_change",
})
OWNER_ONLY_TOOLS = frozenset({"delete_storage_file"})
CONFIRMATION_TOOLS = frozenset({"browser_confirm", "confirm_email_send", "confirm_calendar_change"})

TOOL_FEATURE = {
    "search_crm": "crm", "crm_summary": "crm",
    "list_kanban_tasks": "kanban", "create_kanban_task": "kanban", "update_kanban_task": "kanban",
    "list_storage_files": "storage", "read_storage_text_file": "storage",
    "create_storage_text_file": "storage", "update_storage_text_file": "storage", "delete_storage_file": "storage",
}


class ToolPermissionError(PermissionError):
    def __init__(self, message: str, context: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.context = context


def _ensure_schema(con: Any) -> None:
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS agent_tool_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            tenant_id TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            tool_name TEXT NOT NULL,
            capability TEXT NOT NULL,
            outcome TEXT NOT NULL,
            argument_summary TEXT NOT NULL,
            error_message TEXT NOT NULL DEFAULT '',
            duration_ms INTEGER NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_tool_audit_actor_time
            ON agent_tool_audit(actor_user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_agent_tool_audit_tenant_time
            ON agent_tool_audit(tenant_id, created_at);
        """
    )
    con.commit()


def _scope(con: Any, user_id: str, tool_name: str) -> tuple[str, str]:
    """Resolve the relevant shared company, otherwise a private user tenant."""
    from jiuwenclaw import team_up

    team_up._ensure_schema(con)  # noqa: SLF001 - shared persistence boundary
    feature = TOOL_FEATURE.get(tool_name)
    if feature:
        row = con.execute(
            """SELECT m.team_id, m.role FROM team_members m
               JOIN team_feature_grants g ON g.team_id = m.team_id
               WHERE m.user_id = ? AND g.feature = ?
               ORDER BY m.joined_at ASC LIMIT 1""",
            (user_id, feature),
        ).fetchone()
    else:
        row = con.execute(
            "SELECT team_id, role FROM team_members WHERE user_id = ? ORDER BY joined_at ASC LIMIT 1",
            (user_id,),
        ).fetchone()
    if row:
        return str(row["team_id"]), str(row["role"] or "member").lower()
    return f"user:{user_id}", "owner"


def _capability(tool_name: str) -> str:
    if tool_name in READ_TOOLS:
        return "read"
    if tool_name in OWNER_ONLY_TOOLS:
        return "destructive"
    if tool_name in CONFIRMATION_TOOLS:
        return "confirmed_action"
    if tool_name in WRITE_TOOLS:
        return "write"
    return "unknown"


def _argument_summary(arguments: dict[str, Any]) -> str:
    """Record structure and identifiers, never prompt text, file contents, or secrets."""
    safe: dict[str, Any] = {"keys": sorted(str(key)[:80] for key in arguments)}
    for key in ("task_id", "file_id", "ref", "date", "due_date"):
        value = arguments.get(key)
        if value not in (None, ""):
            safe[key] = str(value)[:160]
    return json.dumps(safe, separators=(",", ":"))


def authorize(tool_name: str) -> dict[str, str]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        tenant_id, role = _scope(con, str(user["id"]), tool_name)
    capability = _capability(tool_name)
    context = {"user_id": str(user["id"]), "tenant_id": tenant_id, "role": role, "capability": capability}
    if capability == "unknown":
        raise ToolPermissionError("This agent tool is not approved.", context)
    if role == "viewer" and capability != "read":
        raise ToolPermissionError("Viewer access is read-only for this workspace.", context)
    if tool_name in OWNER_ONLY_TOOLS and role != "owner":
        raise ToolPermissionError("Only the company owner can perform this destructive action.", context)
    return context


def _record(context: dict[str, str], tool_name: str, arguments: dict[str, Any], outcome: str, duration_ms: int, error: str = "") -> None:
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        con.execute(
            """INSERT INTO agent_tool_audit
               (actor_user_id, tenant_id, actor_role, tool_name, capability, outcome,
                argument_summary, error_message, duration_ms, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (context["user_id"], context["tenant_id"], context["role"], tool_name,
             context["capability"], outcome, _argument_summary(arguments), error[:300],
             max(0, duration_ms), int(time.time())),
        )
        con.commit()


def run(tool_name: str, arguments: dict[str, Any], operation: Callable[[], str]) -> str:
    started = time.monotonic()
    try:
        context = authorize(tool_name)
    except ToolPermissionError as exc:
        if exc.context:
            _record(exc.context, tool_name, arguments, "denied", int((time.monotonic() - started) * 1000), str(exc))
        raise
    try:
        result = operation()
        outcome = "success"
        try:
            payload = json.loads(result)
            if isinstance(payload, dict) and (payload.get("error") or payload.get("ok") is False):
                outcome = "rejected" if payload.get("confirmationRequired") else "failed"
        except (TypeError, json.JSONDecodeError):
            pass
        _record(context, tool_name, arguments, outcome, int((time.monotonic() - started) * 1000))
        return result
    except Exception as exc:
        _record(context, tool_name, arguments, "failed", int((time.monotonic() - started) * 1000), str(exc))
        raise


def recent(limit: int = 100) -> list[dict[str, Any]]:
    user = auth.require_current_user()
    safe_limit = max(1, min(int(limit), 250))
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        rows = con.execute(
            """SELECT tenant_id, actor_role, tool_name, capability, outcome,
                      duration_ms, created_at
               FROM agent_tool_audit WHERE actor_user_id = ?
               ORDER BY created_at DESC, id DESC LIMIT ?""",
            (user["id"], safe_limit),
        ).fetchall()
    return [{
        "tenantId": row["tenant_id"], "role": row["actor_role"],
        "tool": row["tool_name"], "capability": row["capability"],
        "outcome": row["outcome"], "durationMs": row["duration_ms"],
        "createdAt": row["created_at"],
    } for row in rows]
