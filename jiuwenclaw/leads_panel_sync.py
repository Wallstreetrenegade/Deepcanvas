"""Synchronize Leads Panel contacts into one explicitly configured CRM team."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import time
import urllib.request
from datetime import datetime, timezone
from typing import Any

from jiuwenclaw import auth
from jiuwenclaw.utils import get_user_workspace_dir


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _value(row: dict[str, str], *names: str) -> str:
    normalized = {re.sub(r"[^a-z0-9]", "", key.lower()): str(value or "").strip() for key, value in row.items()}
    for name in names:
        value = normalized.get(re.sub(r"[^a-z0-9]", "", name.lower()), "")
        if value:
            return value
    return ""


def _email(value: Any) -> str:
    return str(value or "").strip().lower()


def _phone(value: Any) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    return digits[1:] if len(digits) == 11 and digits.startswith("1") else digits


def _created(value: str, fallback: str) -> str:
    clean = str(value or "").strip()
    if not clean:
        return fallback
    try:
        return datetime.fromisoformat(clean.replace("Z", "+00:00")).astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    except ValueError:
        return clean


def _lead_id(upstream_id: str, email: str, phone: str) -> str:
    identity = upstream_id or email or phone
    return "lead_leadspanel_" + hashlib.sha256(f"leads-panel:{identity}".encode()).hexdigest()[:24]


def _scope_id(team_id: str) -> str:
    return str(get_user_workspace_dir() / "teams" / team_id / "pi_agent")


def _fetch_csv(url: str, bearer_token: str, cookie: str) -> str:
    headers = {"Accept": "text/csv", "User-Agent": "DeepCanvasCRM/1.0"}
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token}"
    if cookie:
        headers["Cookie"] = cookie
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310 - configured provider
        return response.read().decode("utf-8-sig")


def _source_rows(content: str) -> list[dict[str, str]]:
    return [dict(row) for row in csv.DictReader(io.StringIO(content)) if isinstance(row, dict)]


def _merge_rows(payload: dict[str, Any], rows: list[dict[str, str]], now: str) -> dict[str, int]:
    leads = payload.get("leads") if isinstance(payload.get("leads"), list) else []
    by_upstream: dict[str, dict[str, Any]] = {}
    by_identity: dict[str, dict[str, Any]] = {}
    for lead in leads:
        if not isinstance(lead, dict):
            continue
        custom = lead.get("customFields") if isinstance(lead.get("customFields"), dict) else {}
        upstream_id = str(custom.get("leads_panel_id") or "").strip()
        if upstream_id:
            by_upstream[upstream_id] = lead
        email, phone = _email(lead.get("email")), _phone(lead.get("phone"))
        if email:
            by_identity.setdefault(f"email:{email}", lead)
        if phone:
            by_identity.setdefault(f"phone:{phone}", lead)

    stats = {"rows": len(rows), "added": 0, "updated": 0, "duplicates": 0, "invalid": 0}
    added: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        upstream_id = _value(row, "id", "lead id", "lead_id")
        first = _value(row, "first name", "firstname", "first_name")
        last = _value(row, "last name", "lastname", "last_name")
        full_name = " ".join(part for part in (first, last) if part) or _value(row, "name", "full name")
        email = _email(_value(row, "email", "email address"))
        phone = _phone(_value(row, "phone", "phone number", "mobile"))
        lead_name = _value(row, "source", "source name", "campaign", "campaign name", "lead name")
        created_at = _created(_value(row, "created at", "created_at", "created time", "date created"), now)
        identity = upstream_id or (f"email:{email}" if email else f"phone:{phone}" if phone else "")
        if not identity or not full_name:
            stats["invalid"] += 1
            continue
        if identity in seen:
            stats["duplicates"] += 1
            continue
        seen.add(identity)
        lead = by_upstream.get(upstream_id) if upstream_id else None
        lead = lead or (by_identity.get(f"email:{email}") if email else None)
        lead = lead or (by_identity.get(f"phone:{phone}") if phone else None)
        if lead:
            changed = False
            # Never overwrite workflow fields such as stage, owner, notes,
            # called state or assignments. Only refresh source identity data.
            for field, value in (("name", full_name), ("leadName", lead_name), ("email", email), ("phone", phone)):
                if value and lead.get(field) != value:
                    lead[field] = value
                    changed = True
            custom = dict(lead.get("customFields") or {})
            if upstream_id and custom.get("leads_panel_id") != upstream_id:
                custom["leads_panel_id"] = upstream_id
                lead["customFields"] = custom
                changed = True
            if changed:
                lead["updatedAt"] = now
                stats["updated"] += 1
            continue
        custom = {"lead_gen_batch": "Leads Panel"}
        if upstream_id:
            custom["leads_panel_id"] = upstream_id
        new_lead = {
            "id": _lead_id(upstream_id, email, phone), "name": full_name, "leadName": lead_name,
            "company": "", "email": email, "phone": phone, "address": "", "website": "",
            "owner": "", "source": "Leads Panel", "stage": "new", "status": "active", "score": 0,
            "opm": 0, "saleAmount": 0, "nextAction": "", "lastContactAt": "", "tags": [],
            "customFields": custom, "notes": [], "formAnswers": {}, "isNew": True,
            "createdAt": created_at, "updatedAt": now,
        }
        added.append(new_lead)
        stats["added"] += 1
        if upstream_id:
            by_upstream[upstream_id] = new_lead
        if email:
            by_identity[f"email:{email}"] = new_lead
        if phone:
            by_identity[f"phone:{phone}"] = new_lead
    payload["leads"] = added + leads
    payload["lastSavedAt"] = now
    return stats


def sync_leads_panel() -> dict[str, int]:
    url = os.getenv("LEADS_PANEL_EXPORT_URL", "https://theleadspanel.com/api/leads/export.csv").strip()
    token = os.getenv("LEADS_PANEL_BEARER_TOKEN", "").strip()
    cookie = os.getenv("LEADS_PANEL_SESSION_COOKIE", "").strip()
    team_id = os.getenv("LEADS_PANEL_CRM_TEAM_ID", "").strip()
    if not team_id or not (token or cookie):
        raise RuntimeError("Leads Panel sync requires its target team and an API token or session cookie")
    rows = _source_rows(_fetch_csv(url, token, cookie))
    scope, now = _scope_id(team_id), _now_iso()
    with auth._connection() as connection:  # noqa: SLF001
        stored = connection.execute("SELECT payload FROM feature_state WHERE scope_id=? AND feature='crm' FOR UPDATE", (scope,)).fetchone()
        if not stored:
            raise RuntimeError(f"Target CRM team scope does not exist: {team_id}")
        payload = json.loads(stored["payload"])
        stats = _merge_rows(payload, rows, now)
        connection.execute("UPDATE feature_state SET payload=?,updated_at=? WHERE scope_id=? AND feature='crm'",
                           (json.dumps(payload, ensure_ascii=False, separators=(",", ":")), int(time.time()), scope))
        connection.commit()
    return stats


def main() -> None:
    stats = sync_leads_panel()
    print("LEADS_PANEL_SYNC_OK", " ".join(f"{key}={value}" for key, value in stats.items()))


if __name__ == "__main__":
    main()
