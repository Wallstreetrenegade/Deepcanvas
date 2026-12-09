from __future__ import annotations

import json
import os
import time
from typing import Any

from fastapi import APIRouter, HTTPException

from .auth import CurrentUser
from .db import connection

router = APIRouter(prefix="/features", tags=["features"])
ALLOWED_FEATURES = frozenset({"crm", "kanban", "project_flow", "lead_gen", "storage", "video_meeting"})


def _validate_feature(feature: str) -> str:
    if feature not in ALLOWED_FEATURES:
        raise HTTPException(404, "Feature not found")
    return feature


def _legacy_root() -> str:
    return os.getenv("DEEPCANVAS_LEGACY_DATA_ROOT", "/var/data/.jiuwenclaw").rstrip("/")


def _scope_id(user_id: str, feature: str) -> str:
    """Match the current production scope IDs so migration is zero-copy."""
    with connection() as conn:
        row = conn.execute(
            """SELECT t.id FROM teams t
               JOIN team_members m ON m.team_id = t.id
               JOIN team_feature_grants g ON g.team_id = t.id
               WHERE m.user_id = %s AND g.feature = %s
                 AND (SELECT COUNT(*) FROM team_members x WHERE x.team_id = t.id) > 1
               ORDER BY t.created_at ASC LIMIT 1""",
            (user_id, feature),
        ).fetchone()
    if row:
        return f"{_legacy_root()}/teams/{row['id']}/pi_agent"
    return f"{_legacy_root()}/users/{user_id}/pi_agent"


@router.get("/{feature}")
def get_feature(feature: str, user: CurrentUser) -> dict[str, Any]:
    feature = _validate_feature(feature)
    scope_id = _scope_id(user["id"], feature)
    with connection() as conn:
        row = conn.execute(
            "SELECT payload, updated_at FROM feature_state WHERE scope_id = %s AND feature = %s",
            (scope_id, feature),
        ).fetchone()
    return {
        "feature": feature,
        "data": json.loads(row["payload"]) if row else None,
        "updatedAt": row["updated_at"] if row else None,
    }


@router.put("/{feature}")
def put_feature(feature: str, payload: dict[str, Any], user: CurrentUser) -> dict[str, Any]:
    feature = _validate_feature(feature)
    scope_id = _scope_id(user["id"], feature)
    now = int(time.time())
    with connection() as conn:
        conn.execute(
            """INSERT INTO feature_state(scope_id, feature, payload, updated_at)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT(scope_id, feature) DO UPDATE SET
                 payload = excluded.payload, updated_at = excluded.updated_at""",
            (scope_id, feature, json.dumps(payload), now),
        )
    return {"feature": feature, "updatedAt": now}
