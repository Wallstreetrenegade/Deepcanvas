# Copyright (c) Huawei Technologies Co., Ltd. 2025. All rights reserved.
"""JSON-file backed state store for the PI Agent.

Each feature has its own file under ``<user_workspace>/pi_agent/``:

- ``kanban.json``        : list of KanbanCard-like dicts
- ``crm.json``           : CRM snapshot with leads, columns, filters, and view settings
- ``project_flow.json``  : Project Flow board snapshot with nodes, edges, AI prompts, generator metadata, and URL-ingested flows

The shapes mirror the frontend Zustand stores so the frontend can push its
localStorage here with a single RPC call. The PI agent reads/writes these
files through a small helper that avoids touching disk on every attribute
access (cached with mtime invalidation).
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from jiuwenclaw.auth import get_current_user_data_dir
from jiuwenclaw import auth, database

logger = logging.getLogger(__name__)

_LOCK = threading.RLock()
_CACHE: dict[str, tuple[float, Any]] = {}


def _postgres_scope(feature: str) -> str:
    return str(_base_dir_for_feature(feature))


def _ensure_postgres_schema(con: Any) -> None:
    con.execute(
        """CREATE TABLE IF NOT EXISTS feature_state (
            scope_id TEXT NOT NULL,
            feature TEXT NOT NULL,
            payload TEXT NOT NULL,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (scope_id, feature)
        )"""
    )
    con.execute(
        """CREATE TABLE IF NOT EXISTS task_audit_log (
            id TEXT PRIMARY KEY,
            scope_id TEXT NOT NULL,
            actor_user_id TEXT NOT NULL,
            task_id TEXT NOT NULL,
            action TEXT NOT NULL,
            changed_fields TEXT NOT NULL,
            created_at BIGINT NOT NULL
        )"""
    )
    con.execute("CREATE INDEX IF NOT EXISTS idx_task_audit_scope_created ON task_audit_log(scope_id, created_at)")
    con.commit()


def _merge_crm_snapshots(current: Any, incoming: Any) -> Any:
    """Keep newer per-lead edits when collaborative clients save snapshots."""
    if not isinstance(current, dict) or not isinstance(incoming, dict):
        return incoming
    current_leads = current.get("leads")
    incoming_leads = incoming.get("leads")
    if not isinstance(current_leads, list) or not isinstance(incoming_leads, list):
        return incoming

    def unique_leads_by_id(leads: list[Any]) -> list[Any]:
        """Collapse duplicate record ids before collaborative snapshot merging."""
        result: list[Any] = []
        positions: dict[str, int] = {}
        for lead in leads:
            if not isinstance(lead, dict) or not lead.get("id"):
                result.append(lead)
                continue
            lead_id = str(lead["id"])
            position = positions.get(lead_id)
            if position is None:
                positions[lead_id] = len(result)
                result.append(lead)
                continue
            existing = result[position]
            existing_updated = str(existing.get("updatedAt") or existing.get("updated_at") or "")
            candidate_updated = str(lead.get("updatedAt") or lead.get("updated_at") or "")
            if candidate_updated >= existing_updated:
                result[position] = lead
        return result

    current_leads = unique_leads_by_id(current_leads)
    incoming_leads = unique_leads_by_id(incoming_leads)
    current_by_id = {
        str(lead.get("id")): lead
        for lead in current_leads
        if isinstance(lead, dict) and lead.get("id")
    }
    tombstones = dict(current.get("deletedLeadIds") if isinstance(current.get("deletedLeadIds"), dict) else {})
    if isinstance(incoming.get("deletedLeadIds"), dict):
        for lead_id, deleted_at in incoming["deletedLeadIds"].items():
            if str(deleted_at or "") > str(tombstones.get(str(lead_id)) or ""):
                tombstones[str(lead_id)] = str(deleted_at)
    incoming_ids: set[str] = set()
    merged_leads: list[Any] = []
    for incoming_lead in incoming_leads:
        if not isinstance(incoming_lead, dict) or not incoming_lead.get("id"):
            merged_leads.append(incoming_lead)
            continue
        incoming_id = str(incoming_lead.get("id"))
        deleted_at = str(tombstones.get(incoming_id) or "")
        incoming_updated = str(incoming_lead.get("updatedAt") or incoming_lead.get("updated_at") or "")
        if deleted_at and deleted_at >= incoming_updated:
            continue
        incoming_ids.add(incoming_id)
        current_lead = current_by_id.get(incoming_id)
        if current_lead is None:
            # The server is the authority for whether an imported identity is
            # new. This also supports clients that were open before the NEW
            # badge field was deployed.
            new_lead = dict(incoming_lead)
            new_lead["isNew"] = True
            merged_leads.append(new_lead)
            continue
        current_updated = str(current_lead.get("updatedAt") or current_lead.get("updated_at") or "")
        selected_lead = dict(current_lead if current_updated > incoming_updated else incoming_lead)
        # Notes are append-only collaboration data. A teammate may save a
        # newer stage/field edit from a stale drawer, so choosing the newest
        # whole lead must never discard notes already stored by another user.
        note_by_id: dict[str, Any] = {}
        for note in [
            *(current_lead.get("notes") if isinstance(current_lead.get("notes"), list) else []),
            *(incoming_lead.get("notes") if isinstance(incoming_lead.get("notes"), list) else []),
        ]:
            if not isinstance(note, dict):
                continue
            note_id = str(note.get("id") or "")
            identity = note_id or f"{note.get('createdAt', '')}:{note.get('body', '')}"
            if identity:
                note_by_id[identity] = note
        selected_lead["notes"] = sorted(
            note_by_id.values(),
            key=lambda note: str(note.get("createdAt") or ""),
            reverse=True,
        )
        # NEW is monotonic after contact: once any successful call boundary
        # records a last-contact date (or a newer explicit update clears it),
        # stale collaborative tabs may never resurrect the badge.
        was_contacted = bool(current_lead.get("lastContactAt") or incoming_lead.get("lastContactAt"))
        if was_contacted or current_lead.get("isNew") is False:
            selected_lead["isNew"] = False
        elif incoming_updated >= current_updated and incoming_lead.get("isNew") is False:
            selected_lead["isNew"] = False
        elif current_lead.get("isNew") is True:
            selected_lead["isNew"] = True
        merged_leads.append(selected_lead)

    # A stale collaborative tab must never erase server-side records merely
    # because its older whole-snapshot payload does not contain them. Explicit
    # deletion must use a dedicated mutation boundary; snapshot sync is
    # additive/merging and therefore preserves every server-only lead.
    merged_leads.extend(
        lead
        for lead_id, lead in current_by_id.items()
        if lead_id not in incoming_ids and lead_id not in tombstones
    )

    # When an incoming snapshot is missing server-known leads, it is a stale or
    # partially initialized browser cache. Keep the server's CRM configuration
    # (columns, stages, filters, forms, favorites) as the base as well as its
    # missing leads. A complete/newer snapshot may still replace that config.
    incoming_is_truncated = len(incoming_ids) < len(current_by_id)
    merged = dict(current if incoming_is_truncated else incoming)
    merged["leads"] = merged_leads
    merged["deletedLeadIds"] = tombstones

    # Pipeline options and the column catalog are collaborative configuration,
    # not per-lead data. A stale browser may still contain options or columns
    # that another teammate explicitly deleted. Preserve the newest config as
    # one unit so ordinary lead edits cannot resurrect those deleted values.
    current_config_updated = str(current.get("configUpdatedAt") or "")
    incoming_config_updated = str(incoming.get("configUpdatedAt") or "")
    config_keys = ("columns", "stageOptions", "stageColors", "sourceOptions")
    if current_config_updated or incoming_config_updated:
        config_source = incoming if incoming_config_updated >= current_config_updated else current
        for key in config_keys:
            if key in config_source:
                merged[key] = config_source[key]
        merged["configUpdatedAt"] = max(current_config_updated, incoming_config_updated)
        merged["schemaVersion"] = max(
            int(current.get("schemaVersion") or 0),
            int(incoming.get("schemaVersion") or 0),
        )

    current_favorites_updated = str(current.get("favoriteStagesUpdatedAt") or "")
    incoming_favorites_updated = str(incoming.get("favoriteStagesUpdatedAt") or "")
    if current_favorites_updated > incoming_favorites_updated:
        merged["favoriteStages"] = current.get("favoriteStages", [])
        merged["favoriteStagesUpdatedAt"] = current_favorites_updated
    current_dialer_updated = str(current.get("powerDialerUpdatedAt") or "")
    incoming_dialer_updated = str(incoming.get("powerDialerUpdatedAt") or "")
    if current_dialer_updated > incoming_dialer_updated:
        # Queue mutations use their own atomic endpoint. A later unrelated CRM
        # snapshot from an older browser may never roll that queue backward.
        merged["powerDialerLeadIds"] = current.get("powerDialerLeadIds", [])
        merged["powerDialerUpdatedAt"] = current_dialer_updated
    return merged


def _newest_tombstones(current: Any, incoming: Any, key: str) -> dict[str, str]:
    result = dict(current.get(key) if isinstance(current.get(key), dict) else {})
    for item_id, deleted_at in (incoming.get(key) if isinstance(incoming.get(key), dict) else {}).items():
        clean_id = str(item_id)
        value = str(deleted_at or "")
        if value > str(result.get(clean_id) or ""):
            result[clean_id] = value
    return result


def _merge_timestamped_items(current: Any, incoming: Any, tombstones: dict[str, str]) -> list[Any]:
    """Merge collaborative records by id/updatedAt while honoring deletions."""
    current_items = current if isinstance(current, list) else []
    incoming_items = incoming if isinstance(incoming, list) else []
    current_by_id = {
        str(item.get("id")): item for item in current_items
        if isinstance(item, dict) and item.get("id")
    }
    result: list[Any] = []
    seen: set[str] = set()
    for item in incoming_items:
        if not isinstance(item, dict) or not item.get("id"):
            result.append(item)
            continue
        item_id = str(item["id"])
        seen.add(item_id)
        existing = current_by_id.get(item_id)
        incoming_updated = str(item.get("updatedAt") or item.get("updated_at") or "")
        current_updated = str((existing or {}).get("updatedAt") or (existing or {}).get("updated_at") or "")
        selected = existing if existing is not None and current_updated > incoming_updated else item
        selected_updated = max(current_updated, incoming_updated)
        if str(tombstones.get(item_id) or "") >= selected_updated:
            continue
        result.append(selected)
    for item_id, item in current_by_id.items():
        if item_id in seen:
            continue
        updated = str(item.get("updatedAt") or item.get("updated_at") or "")
        if str(tombstones.get(item_id) or "") < updated:
            result.append(item)
    return result


def _merge_kanban_snapshots(current: Any, incoming: Any) -> Any:
    """Merge team task snapshots without allowing stale tabs to lose work."""
    if not isinstance(current, dict) or not isinstance(incoming, dict):
        return incoming
    entry_deletes = _newest_tombstones(current, incoming, "deletedEntryIds")
    card_deletes = _newest_tombstones(current, incoming, "deletedCardIds")
    calendar_deletes = _newest_tombstones(current, incoming, "deletedCalendarItemIds")

    current_boards = {
        str(board.get("id")): board for board in current.get("boards", [])
        if isinstance(board, dict) and board.get("id")
    }
    incoming_boards = incoming.get("boards") if isinstance(incoming.get("boards"), list) else []
    merged_boards: list[Any] = []
    seen_boards: set[str] = set()
    for board in incoming_boards:
        if not isinstance(board, dict) or not board.get("id"):
            merged_boards.append(board)
            continue
        board_id = str(board["id"])
        seen_boards.add(board_id)
        existing = current_boards.get(board_id, {})
        merged_board = dict(board)
        merged_board["entries"] = _merge_timestamped_items(existing.get("entries"), board.get("entries"), entry_deletes)
        merged_board["cards"] = _merge_timestamped_items(existing.get("cards"), board.get("cards"), card_deletes)
        merged_boards.append(merged_board)
    merged_boards.extend(board for board_id, board in current_boards.items() if board_id not in seen_boards)

    merged = dict(incoming)
    merged["boards"] = merged_boards
    merged["calendarItems"] = _merge_timestamped_items(current.get("calendarItems"), incoming.get("calendarItems"), calendar_deletes)
    merged["deletedEntryIds"] = entry_deletes
    merged["deletedCardIds"] = card_deletes
    merged["deletedCalendarItemIds"] = calendar_deletes
    active_id = str(merged.get("activeBoardId") or "")
    active = next((board for board in merged_boards if isinstance(board, dict) and str(board.get("id")) == active_id), None)
    if active:
        merged["entries"] = active.get("entries", [])
        merged["columns"] = active.get("columns", [])
        merged["cards"] = active.get("cards", [])
    else:
        merged["entries"] = _merge_timestamped_items(current.get("entries"), incoming.get("entries"), entry_deletes)
        merged["cards"] = _merge_timestamped_items(current.get("cards"), incoming.get("cards"), card_deletes)
    return merged


def _canonical_tasks(snapshot: Any) -> dict[str, dict[str, Any]]:
    if not isinstance(snapshot, dict):
        return {}
    tasks = {
        str(item["id"]): item for item in snapshot.get("entries", [])
        if isinstance(item, dict) and item.get("id")
    }
    for card in snapshot.get("cards", []):
        if isinstance(card, dict) and card.get("id") and not card.get("sourceEntryId"):
            tasks[str(card["id"])] = card
    return tasks


def _write_task_audit(con: Any, scope_id: str, before: Any, after: Any) -> None:
    old_tasks = _canonical_tasks(before)
    new_tasks = _canonical_tasks(after)
    actor = auth.get_current_user_id()
    now = int(time.time())
    ignored = {"updatedAt", "updated_at", "createdAt", "created_at"}
    for task_id in sorted(set(old_tasks) | set(new_tasks)):
        old = old_tasks.get(task_id)
        new = new_tasks.get(task_id)
        if old is None:
            action, fields = "created", sorted(key for key in new or {} if key not in ignored)
        elif new is None:
            action, fields = "deleted", []
        else:
            fields = sorted(key for key in set(old) | set(new) if key not in ignored and old.get(key) != new.get(key))
            if not fields:
                continue
            if "assigneeId" in fields or "assigneeName" in fields:
                action = "reassigned"
            elif "completed" in fields:
                action = "completed" if new.get("completed") else "reopened"
            elif "columnId" in fields:
                action = "moved"
            else:
                action = "updated"
        con.execute(
            "INSERT INTO task_audit_log(id, scope_id, actor_user_id, task_id, action, changed_fields, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (f"audit_{uuid.uuid4().hex}", scope_id, actor, task_id, action, json.dumps(fields), now),
        )


def delete_crm_leads(lead_ids: list[str], deleted_at: str) -> int:
    """Atomically remove CRM leads and retain tombstones against stale clients."""
    clean_ids = {str(value).strip() for value in lead_ids if str(value).strip()}
    if not clean_ids:
        return 0
    current = load_feature("crm", default={})
    if not isinstance(current, dict):
        current = {}
    leads = current.get("leads") if isinstance(current.get("leads"), list) else []
    remaining = [lead for lead in leads if not (isinstance(lead, dict) and str(lead.get("id") or "") in clean_ids)]
    deleted_count = len(leads) - len(remaining)
    tombstones = dict(current.get("deletedLeadIds") or {})
    for lead_id in clean_ids:
        tombstones[lead_id] = deleted_at
    current["leads"] = remaining
    current["deletedLeadIds"] = tombstones
    save_feature("crm", current)
    return deleted_count


def _base_dir() -> Path:
    # A granted feature moves into team-owned storage; every other feature
    # remains in the authenticated user's private directory.
    return _base_dir_for_feature("")


def _base_dir_for_feature(feature: str) -> Path:
    if feature:
        from jiuwenclaw.team_up import shared_feature_dir

        shared = shared_feature_dir(feature)
        if shared is not None:
            return shared
    base = get_current_user_data_dir() / "pi_agent"
    base.mkdir(parents=True, exist_ok=True)
    return base


def _feature_path(feature: str) -> Path:
    safe = feature.replace("/", "_").replace("\\", "_")
    return _base_dir_for_feature(feature) / f"{safe}.json"


def load_feature(feature: str, default: Any = None) -> Any:
    """Load a feature's JSON blob. Returns ``default`` if file is missing."""
    if database.is_postgres():
        with auth._connection() as con:  # noqa: SLF001
            _ensure_postgres_schema(con)
            row = con.execute(
                "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = ?",
                (_postgres_scope(feature), feature),
            ).fetchone()
        if not row:
            return default if default is not None else []
        try:
            return json.loads(row["payload"])
        except (TypeError, json.JSONDecodeError):
            logger.exception("[pi_agent.state] invalid PostgreSQL payload for %s", feature)
            return default if default is not None else []
    path = _feature_path(feature)
    with _LOCK:
        if not path.exists():
            return default if default is not None else []
        try:
            mtime = path.stat().st_mtime
        except OSError:
            return default if default is not None else []
        cached = _CACHE.get(str(path))
        if cached and cached[0] == mtime:
            return cached[1]
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError) as exc:
            logger.warning("[pi_agent.state] failed to read %s: %s", path, exc)
            return default if default is not None else []
        _CACHE[str(path)] = (mtime, data)
        return data


def save_feature(feature: str, data: Any) -> None:
    """Write a feature JSON blob atomically and refresh the cache."""
    if database.is_postgres():
        scope_id = _postgres_scope(feature)
        with _LOCK, auth._connection() as con:  # noqa: SLF001
            _ensure_postgres_schema(con)
            row = con.execute(
                "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = ? FOR UPDATE",
                (scope_id, feature),
            ).fetchone()
            previous_data: Any = {}
            if row:
                try:
                    previous_data = json.loads(row["payload"])
                except (TypeError, json.JSONDecodeError):
                    previous_data = {}
            if feature == "crm" and row:
                data = _merge_crm_snapshots(previous_data, data)
            elif feature == "kanban" and row:
                data = _merge_kanban_snapshots(previous_data, data)
                _write_task_audit(con, scope_id, previous_data, data)
            elif feature == "kanban":
                _write_task_audit(con, scope_id, {}, data)
            con.execute(
                """INSERT INTO feature_state(scope_id, feature, payload, updated_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(scope_id, feature) DO UPDATE SET
                     payload = excluded.payload, updated_at = excluded.updated_at""",
                (scope_id, feature, json.dumps(data, ensure_ascii=False), int(time.time())),
            )
            con.commit()
        return
    path = _feature_path(feature)
    tmp = path.with_suffix(".json.tmp")
    with _LOCK:
        try:
            # Keep the immediately previous CRM snapshot recoverable. CRM is
            # collaborative and a stale/empty client must not make lead loss
            # irreversible even if it reaches this persistence boundary.
            if feature in {"crm", "kanban"} and path.is_file():
                backup = path.with_suffix(".json.bak")
                shutil.copy2(path, backup)
                try:
                    with open(path, "r", encoding="utf-8") as current_file:
                        current_data = json.load(current_file)
                        data = _merge_crm_snapshots(current_data, data) if feature == "crm" else _merge_kanban_snapshots(current_data, data)
                except (OSError, json.JSONDecodeError):
                    pass
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, path)
            try:
                _CACHE[str(path)] = (path.stat().st_mtime, data)
            except OSError:
                _CACHE.pop(str(path), None)
        except OSError as exc:
            logger.warning("[pi_agent.state] failed to write %s: %s", path, exc)
            raise


def mutate_crm_power_dialer(action: str, lead_ids: list[str]) -> dict[str, Any]:
    """Atomically mutate the shared CRM dialer queue."""
    if action not in {"add", "remove", "clear"}:
        raise ValueError("Unsupported power dialer action")
    requested = [str(item).strip() for item in lead_ids if str(item).strip()]
    if database.is_postgres():
        scope_id = _postgres_scope("crm")
        with _LOCK, auth._connection() as con:  # noqa: SLF001
            _ensure_postgres_schema(con)
            row = con.execute(
                "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = 'crm' FOR UPDATE",
                (scope_id,),
            ).fetchone()
            snapshot = json.loads(row["payload"]) if row and row["payload"] else {}
            if not isinstance(snapshot, dict):
                snapshot = {}
            leads = snapshot.get("leads") if isinstance(snapshot.get("leads"), list) else []
            callable_ids = {
                str(lead.get("id")) for lead in leads
                if isinstance(lead, dict) and lead.get("id") and str(lead.get("phone") or "").strip()
            }
            queue = [
                str(item) for item in snapshot.get("powerDialerLeadIds", []) if str(item) in callable_ids
            ] if isinstance(snapshot.get("powerDialerLeadIds"), list) else []
            if action == "add":
                queue.extend(item for item in requested if item in callable_ids and item not in queue)
            elif action == "remove":
                removing = set(requested)
                queue = [item for item in queue if item not in removing]
            else:
                queue = []
            snapshot["powerDialerLeadIds"] = queue
            snapshot["powerDialerUpdatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            snapshot["lastSavedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            payload = json.dumps(snapshot, ensure_ascii=False)
            con.execute(
                """INSERT INTO feature_state(scope_id, feature, payload, updated_at)
                   VALUES (?, 'crm', ?, ?)
                   ON CONFLICT(scope_id, feature) DO UPDATE SET
                     payload = excluded.payload, updated_at = excluded.updated_at""",
                (scope_id, payload, int(time.time())),
            )
            con.commit()
            return {"powerDialerLeadIds": queue, "data": snapshot}

    snapshot = load_feature("crm", default={})
    if not isinstance(snapshot, dict):
        snapshot = {}
    leads = snapshot.get("leads") if isinstance(snapshot.get("leads"), list) else []
    callable_ids = {
        str(lead.get("id")) for lead in leads
        if isinstance(lead, dict) and lead.get("id") and str(lead.get("phone") or "").strip()
    }
    queue = [str(item) for item in snapshot.get("powerDialerLeadIds", []) if str(item) in callable_ids]
    if action == "add":
        queue.extend(item for item in requested if item in callable_ids and item not in queue)
    elif action == "remove":
        removing = set(requested)
        queue = [item for item in queue if item not in removing]
    else:
        queue = []
    snapshot["powerDialerLeadIds"] = queue
    snapshot["powerDialerUpdatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    save_feature("crm", snapshot)
    return {"powerDialerLeadIds": queue, "data": snapshot}


def list_features() -> list[str]:
    """Return all feature keys currently persisted on disk."""
    if database.is_postgres():
        with auth._connection() as con:  # noqa: SLF001
            _ensure_postgres_schema(con)
            rows = con.execute(
                "SELECT feature FROM feature_state WHERE scope_id = ? ORDER BY feature",
                (_postgres_scope(""),),
            ).fetchall()
        return [str(row["feature"]) for row in rows]
    try:
        return sorted(p.stem for p in _base_dir().glob("*.json"))
    except OSError:
        return []


def base_dir_str() -> str:
    return str(_base_dir())


def copy_feature_scope(source_scope: str, target_scope: str, feature: str, *, overwrite: bool = False) -> None:
    """Copy one PostgreSQL-backed feature snapshot between private/team scopes."""
    if not database.is_postgres():
        return
    with auth._connection() as con:  # noqa: SLF001
        _ensure_postgres_schema(con)
        row = con.execute(
            "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = ?",
            (source_scope, feature),
        ).fetchone()
        if not row:
            return
        if overwrite:
            con.execute(
                """INSERT INTO feature_state(scope_id, feature, payload, updated_at) VALUES (?, ?, ?, ?)
                   ON CONFLICT(scope_id, feature) DO UPDATE SET
                     payload = excluded.payload, updated_at = excluded.updated_at""",
                (target_scope, feature, row["payload"], int(time.time())),
            )
        else:
            con.execute(
                """INSERT INTO feature_state(scope_id, feature, payload, updated_at) VALUES (?, ?, ?, ?)
                   ON CONFLICT(scope_id, feature) DO NOTHING""",
                (target_scope, feature, row["payload"], int(time.time())),
            )
        con.commit()

