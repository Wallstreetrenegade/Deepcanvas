"""Idempotently synchronize confirmed QLabs buyers into one shared CRM."""

from __future__ import annotations

import hashlib
import http.cookiejar
import json
import os
import re
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any

from jiuwenclaw import auth
from jiuwenclaw.utils import get_user_workspace_dir


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _email(value: Any) -> str:
    return str(value or "").strip().lower()


def _phone(value: Any) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    return digits[1:] if len(digits) == 11 and digits.startswith("1") else digits


def _scope_id(team_id: str) -> str:
    return str(get_user_workspace_dir() / "teams" / team_id / "pi_agent")


def _lead_id(buyer_id: Any) -> str:
    digest = hashlib.sha256(f"qlabs-buyer:{buyer_id}".encode()).hexdigest()[:24]
    return f"lead_qlabs_{digest}"


def _request_json(opener: urllib.request.OpenerDirector, url: str, *, body: dict[str, Any] | None = None) -> dict[str, Any]:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(
        url,
        data=data,
        method="POST" if body is not None else "GET",
        headers={"Content-Type": "application/json", "User-Agent": "DeepCanvasCRM/1.0"},
    )
    with opener.open(request, timeout=30) as response:  # noqa: S310 - administrator-configured provider
        value = json.loads(response.read().decode("utf-8"))
    if not isinstance(value, dict):
        raise RuntimeError("QLabs returned an invalid response")
    return value


def _fetch_buyers(base_url: str, admin_pin: str) -> list[dict[str, Any]]:
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    _request_json(opener, f"{base_url}/api/admin/login", body={"pin": admin_pin})
    buyers: list[dict[str, Any]] = []
    page = 1
    while True:
        query = urllib.parse.urlencode({"page": page, "q": ""})
        payload = _request_json(opener, f"{base_url}/api/admin/sales?{query}")
        items = payload.get("items")
        if not isinstance(items, list):
            raise RuntimeError("QLabs buyer response did not contain an items list")
        buyers.extend(item for item in items if isinstance(item, dict))
        pagination = payload.get("pagination") if isinstance(payload.get("pagination"), dict) else {}
        pages = max(1, int(pagination.get("pages") or 1))
        if page >= pages:
            break
        page += 1
        if page > 500:
            raise RuntimeError("QLabs buyer pagination exceeded the safety limit")
    return buyers


def sync_qlabs_buyers() -> dict[str, int]:
    base_url = os.getenv("QLABS_BASE_URL", "https://www.getqlabs.dev").strip().rstrip("/")
    admin_pin = os.getenv("QLABS_ADMIN_PIN", "").strip()
    team_id = os.getenv("QLABS_CRM_TEAM_ID", "").strip()
    lead_name = os.getenv("QLABS_CRM_LEAD_NAME", "Money Labs").strip() or "Money Labs"
    if not admin_pin or not team_id:
        raise RuntimeError("QLabs buyer sync is not configured")

    buyers = _fetch_buyers(base_url, admin_pin)
    now = _now_iso()
    scope = _scope_id(team_id)
    stats = {"buyers": len(buyers), "added": 0, "updated": 0, "duplicates": 0, "invalid": 0}

    with auth._connection() as connection:  # noqa: SLF001 - product persistence boundary
        stored = connection.execute(
            "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = 'crm' FOR UPDATE",
            (scope,),
        ).fetchone()
        if not stored:
            # A newly provisioned company may not have opened CRM yet. Create
            # only that team's empty shared state; never seed it from another
            # user's or company's CRM.
            empty_payload = {
                "schemaVersion": 13,
                "leads": [],
                "powerDialerLeadIds": [],
                "favoriteStages": [],
                "sourceOptions": ["Website", "Referral", "Outbound", "Event", "Partner"],
                "lastSavedAt": now,
            }
            connection.execute(
                """INSERT INTO feature_state(scope_id, feature, payload, updated_at)
                   VALUES (?, 'crm', ?, ?)
                   ON CONFLICT(scope_id, feature) DO NOTHING""",
                (scope, json.dumps(empty_payload, separators=(",", ":")), int(time.time())),
            )
            stored = connection.execute(
                "SELECT payload FROM feature_state WHERE scope_id = ? AND feature = 'crm' FOR UPDATE",
                (scope,),
            ).fetchone()
        if not stored:
            raise RuntimeError(f"Could not initialize shared CRM scope for team {team_id}")
        payload = json.loads(stored["payload"])
        leads = payload.get("leads") if isinstance(payload.get("leads"), list) else []
        by_identity: dict[str, dict[str, Any]] = {}
        by_buyer_id: dict[str, dict[str, Any]] = {}
        for lead in leads:
            if not isinstance(lead, dict):
                continue
            custom = lead.get("customFields") if isinstance(lead.get("customFields"), dict) else {}
            buyer_id = str(custom.get("qlabs_buyer_id") or "").strip()
            if buyer_id:
                by_buyer_id.setdefault(buyer_id, lead)
            email = _email(lead.get("email"))
            phone = _phone(lead.get("phone"))
            if email:
                by_identity.setdefault(f"email:{email}", lead)
            if phone:
                by_identity.setdefault(f"phone:{phone}", lead)

        added: list[dict[str, Any]] = []
        seen: set[str] = set()
        for buyer in buyers:
            buyer_id = str(buyer.get("id") or "").strip()
            email = _email(buyer.get("email"))
            phone = _phone(buyer.get("phone"))
            if not email and not phone:
                stats["invalid"] += 1
                continue
            identity = f"buyer:{buyer_id}" if buyer_id else (f"email:{email}" if email else f"phone:{phone}")
            if identity in seen:
                stats["duplicates"] += 1
                continue
            seen.add(identity)
            name = " ".join(
                part for part in (str(buyer.get("first_name") or "").strip(), str(buyer.get("last_name") or "").strip()) if part
            )
            custom_updates = {
                "lead_gen_batch": "Money Labs Buyers",
                "qlabs_buyer_id": buyer_id,
                "qlabs_first_purchase": str(buyer.get("first_purchase_at") or ""),
                "qlabs_last_purchase": str(buyer.get("last_purchase_at") or ""),
                "qlabs_products": str(buyer.get("products") or ""),
                "qlabs_purchase_count": str(buyer.get("purchase_count") or ""),
                "qlabs_gross_sales": str(buyer.get("gross_sales") or ""),
                "qlabs_net_sales": str(buyer.get("net_sales") or ""),
            }
            lead = by_buyer_id.get(buyer_id) if buyer_id else None
            if lead is None:
                candidate = by_identity.get(f"email:{email}") if email else None
                candidate = candidate or (by_identity.get(f"phone:{phone}") if phone else None)
                candidate_custom = candidate.get("customFields") if candidate and isinstance(candidate.get("customFields"), dict) else {}
                candidate_buyer_id = str(candidate_custom.get("qlabs_buyer_id") or "").strip()
                # Merge with ordinary pre-existing CRM contacts, but never
                # collapse two distinct confirmed QLabs buyers who happen to
                # share a phone number or email address.
                if not candidate_buyer_id or candidate_buyer_id == buyer_id:
                    lead = candidate
            if lead is not None:
                changed = False
                for field, value in (("name", name), ("email", email), ("phone", phone), ("leadName", lead_name)):
                    if value and lead.get(field) != value:
                        lead[field] = value
                        changed = True
                custom = dict(lead.get("customFields") or {})
                for field, value in custom_updates.items():
                    if value and custom.get(field) != value:
                        custom[field] = value
                        changed = True
                if changed:
                    lead["customFields"] = custom
                    lead["updatedAt"] = now
                    stats["updated"] += 1
                continue

            created = str(buyer.get("first_purchase_at") or now)
            lead = {
                "id": _lead_id(buyer.get("id")), "name": name or email or phone, "leadName": lead_name,
                "company": "", "email": email, "phone": phone, "address": "", "website": "",
                "owner": "", "source": "QLabs Buyers", "stage": "new", "status": "active", "score": 0,
                "opm": 0, "saleAmount": 0, "nextAction": "", "lastContactAt": "", "tags": ["buyer"],
                "customFields": {key: value for key, value in custom_updates.items() if value},
                "notes": [], "formAnswers": {}, "isNew": True, "createdAt": created, "updatedAt": now,
            }
            added.append(lead)
            if buyer_id:
                by_buyer_id[buyer_id] = lead
            if email:
                by_identity[f"email:{email}"] = lead
            if phone:
                by_identity[f"phone:{phone}"] = lead
            stats["added"] += 1

        payload["leads"] = added + leads
        payload["lastSavedAt"] = now
        connection.execute(
            "UPDATE feature_state SET payload = ?, updated_at = ? WHERE scope_id = ? AND feature = 'crm'",
            (json.dumps(payload, ensure_ascii=False, separators=(",", ":")), int(time.time()), scope),
        )
        connection.commit()
    return stats


def main() -> None:
    stats = sync_qlabs_buyers()
    print("QLABS_BUYERS_SYNC_OK", " ".join(f"{key}={value}" for key, value in stats.items()))


if __name__ == "__main__":
    main()
