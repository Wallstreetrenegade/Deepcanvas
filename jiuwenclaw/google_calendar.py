"""Per-user Google Calendar OAuth and event synchronization."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date as date_type, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from jiuwenclaw import auth, database

_SCOPES = (
    "openid",
    "email",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
)


def _config() -> dict[str, str]:
    return {
        "client_id": os.getenv("GOOGLE_CALENDAR_CLIENT_ID", "").strip(),
        "client_secret": os.getenv("GOOGLE_CALENDAR_CLIENT_SECRET", "").strip(),
        "redirect_uri": os.getenv("GOOGLE_CALENDAR_REDIRECT_URI", "").strip(),
        "encryption_key": os.getenv("GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY", "").strip(),
    }


def _shared_calendar_config() -> dict[str, tuple[str, ...]]:
    """Return the explicit team-to-calendar allowlist.

    Shared access is limited to Calendar operations. Gmail continues to use
    only the current user's own OAuth grants.
    """
    raw = os.getenv("GOOGLE_TEAM_SHARED_CALENDARS_JSON", "").strip()
    if not raw or len(raw) > 20000:
        return {}
    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    if not isinstance(payload, dict):
        return {}
    result: dict[str, tuple[str, ...]] = {}
    for raw_team_id, raw_emails in list(payload.items())[:100]:
        team_id = str(raw_team_id or "").strip()
        if not team_id or not isinstance(raw_emails, list):
            continue
        emails = tuple(dict.fromkeys(
            str(value or "").strip().lower()
            for value in raw_emails[:20]
            if "@" in str(value or "") and "\r" not in str(value) and "\n" not in str(value)
        ))
        if emails:
            result[team_id] = emails
    return result


def _require_config() -> dict[str, str]:
    config = _config()
    if not all(config.values()):
        raise auth.AuthError("Google Calendar is not configured yet.", "GOOGLE_CALENDAR_NOT_CONFIGURED")
    return config


def _cipher():  # noqa: ANN202
    from cryptography.fernet import Fernet
    raw = _require_config()["encryption_key"].encode()
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(raw).digest()))


def _encrypt(value: str) -> str:
    return _cipher().encrypt(value.encode()).decode()


def _decrypt(value: str) -> str:
    return _cipher().decrypt(value.encode()).decode()


def _schema(con) -> None:  # noqa: ANN001
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS google_calendar_connections (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            access_token TEXT NOT NULL,
            refresh_token TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            email TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS google_calendar_oauth_states (
            state TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS google_workspace_capabilities (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            scopes TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS google_email_send_confirmations (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            draft_id TEXT NOT NULL,
            preview_json TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS google_calendar_change_confirmations (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            action TEXT NOT NULL,
            event_id TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            preview_json TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS google_calendar_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            action TEXT NOT NULL,
            event_id TEXT NOT NULL,
            summary TEXT NOT NULL,
            source_type TEXT NOT NULL DEFAULT '',
            source_id TEXT NOT NULL DEFAULT '',
            outcome TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_google_calendar_audit_user_time
            ON google_calendar_audit(user_id, created_at DESC);
        """
    )
    if database.is_postgres():
        columns = {str(row["column_name"]) for row in con.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='google_calendar_connections'"
        ).fetchall()}
    else:
        columns = {str(row["name"]) for row in con.execute("PRAGMA table_info(google_calendar_connections)").fetchall()}
    if "id" not in columns:
        # The original table allowed only one Google account per Deep Canvas
        # user. Migrate it in place without discarding the existing grant.
        if database.is_postgres():
            con.executescript(
                """
                ALTER TABLE google_calendar_connections ADD COLUMN id TEXT;
                UPDATE google_calendar_connections
                   SET id = md5(random()::text || clock_timestamp()::text || user_id);
                ALTER TABLE google_calendar_connections DROP CONSTRAINT google_calendar_connections_pkey;
                ALTER TABLE google_calendar_connections ALTER COLUMN id SET NOT NULL;
                ALTER TABLE google_calendar_connections ADD PRIMARY KEY (id);
                ALTER TABLE google_calendar_connections ALTER COLUMN email SET DEFAULT '';
                UPDATE google_calendar_connections SET email='' WHERE email IS NULL;
                ALTER TABLE google_calendar_connections ALTER COLUMN email SET NOT NULL;
                CREATE INDEX idx_google_calendar_connections_user
                    ON google_calendar_connections(user_id, created_at);
                """
            )
        else:
            con.executescript(
                """
                ALTER TABLE google_calendar_connections RENAME TO google_calendar_connections_single;
                CREATE TABLE google_calendar_connections (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    access_token TEXT NOT NULL,
                    refresh_token TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    email TEXT NOT NULL DEFAULT '',
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                INSERT INTO google_calendar_connections
                    (id,user_id,access_token,refresh_token,expires_at,email,created_at,updated_at)
                SELECT lower(hex(randomblob(16))),user_id,access_token,refresh_token,expires_at,
                       coalesce(email,''),created_at,updated_at
                  FROM google_calendar_connections_single;
                DROP TABLE google_calendar_connections_single;
                CREATE INDEX idx_google_calendar_connections_user
                    ON google_calendar_connections(user_id, created_at);
                """
            )
    con.commit()


def _request(url: str, *, token: str = "", data: dict[str, Any] | None = None,
             method: str | None = None) -> dict[str, Any]:
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    headers = {"Accept": "application/json", "User-Agent": "DeepCanvas/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    request = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=25) as response:  # noqa: S310
            raw = response.read().decode()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")
        raise auth.AuthError(f"Google Calendar request failed: {detail[:300]}", "GOOGLE_CALENDAR_ERROR") from exc


def _json_request(url: str, token: str, payload: dict[str, Any] | None, method: str = "POST") -> dict[str, Any]:
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode() if payload is not None else None,
        method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=25) as response:  # noqa: S310
            return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")
        raise auth.AuthError(f"Google Calendar request failed: {detail[:300]}", "GOOGLE_CALENDAR_ERROR") from exc


def _google_account_email(token: str) -> str:
    try:
        profile = _request("https://www.googleapis.com/oauth2/v2/userinfo", token=token)
        email = str(profile.get("email") or "").strip().lower()
    except auth.AuthError:
        email = ""
    if email:
        return email
    gmail_profile = _request("https://gmail.googleapis.com/gmail/v1/users/me/profile", token=token)
    return str(gmail_profile.get("emailAddress") or "").strip().lower()


def _backfill_connection_emails(user_id: str) -> None:
    """Label grants created before multi-account identity tracking was added."""
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        connection_ids = [row["id"] for row in con.execute(
            "SELECT id FROM google_calendar_connections WHERE user_id=? AND (email='' OR email IS NULL)", (user_id,),
        ).fetchall()]
    for connection_id in connection_ids:
        try:
            email = _google_account_email(_access_token(user_id, connection_id))
            if not email:
                continue
            with auth._connection() as con:  # noqa: SLF001
                _schema(con)
                con.execute("UPDATE google_calendar_connections SET email=?,updated_at=? WHERE id=? AND user_id=?",
                            (email, int(time.time()), connection_id, user_id))
                con.commit()
        except Exception:
            continue


def _calendar_accounts(user_id: str) -> list[dict[str, Any]]:
    """Return calendar grants available to a user, with team isolation.

    Explicitly configured team calendars are selected first and deduplicated
    by email. The team's owner grant is preferred so every member receives a
    stable routed connection id. Personal Gmail grants are never shared.
    """
    from jiuwenclaw import team_up

    shared_config = _shared_calendar_config()
    shared_accounts: list[dict[str, Any]] = []
    personal_accounts: list[dict[str, Any]] = []
    shared_emails: set[str] = set()
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        team_up._ensure_schema(con)  # noqa: SLF001
        for team_id, emails in shared_config.items():
            team = con.execute(
                """SELECT t.id,t.name,t.owner_user_id FROM teams t
                   JOIN team_members current_member ON current_member.team_id=t.id
                   WHERE t.id=? AND current_member.user_id=? LIMIT 1""",
                (team_id, user_id),
            ).fetchone()
            if not team:
                continue
            for email in emails:
                row = con.execute(
                    """SELECT g.id,g.user_id,g.email,g.created_at,g.updated_at
                       FROM google_calendar_connections g
                       JOIN team_members connection_owner
                         ON connection_owner.user_id=g.user_id AND connection_owner.team_id=?
                       WHERE lower(g.email)=lower(?)
                       ORDER BY CASE WHEN g.user_id=? THEN 0 ELSE 1 END,g.created_at,g.id
                       LIMIT 1""",
                    (team_id, email, team["owner_user_id"]),
                ).fetchone()
                if not row:
                    continue
                normalized_email = str(row["email"] or email).strip().lower()
                shared_emails.add(normalized_email)
                shared_accounts.append({
                    "id": str(row["id"]), "email": normalized_email,
                    "ownerUserId": str(row["user_id"]), "createdAt": int(row["created_at"]),
                    "updatedAt": int(row["updated_at"]), "isShared": True,
                    "teamId": str(team["id"]), "teamName": str(team["name"]),
                })
        for row in con.execute(
            """SELECT id,user_id,email,created_at,updated_at
               FROM google_calendar_connections WHERE user_id=? ORDER BY created_at,id""",
            (user_id,),
        ).fetchall():
            email = str(row["email"] or "Google account").strip()
            if email.lower() in shared_emails:
                continue
            personal_accounts.append({
                "id": str(row["id"]), "email": email, "ownerUserId": user_id,
                "createdAt": int(row["created_at"]), "updatedAt": int(row["updated_at"]),
                "isShared": False, "teamId": "", "teamName": "",
            })
    return [*shared_accounts, *personal_accounts]


def connection_state() -> dict[str, Any]:
    user = auth.require_current_user()
    _backfill_connection_emails(user["id"])
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        rows = con.execute(
            "SELECT id,email,created_at,updated_at FROM google_calendar_connections WHERE user_id=? ORDER BY created_at,id",
            (user["id"],),
        ).fetchall()
        capabilities = con.execute("SELECT scopes FROM google_workspace_capabilities WHERE user_id=?", (user["id"],)).fetchone()
    scopes = str(capabilities["scopes"] if capabilities else "")
    accounts = [{"id": row["id"], "email": row["email"] or "Google account",
                 "connectedAt": row["created_at"], "updatedAt": row["updated_at"],
                 "isShared": False, "canDisconnect": True} for row in rows]
    calendar_accounts = _calendar_accounts(user["id"])
    shared_calendars = [{
        "id": account["id"], "email": account["email"],
        "connectedAt": account["createdAt"], "updatedAt": account["updatedAt"],
        "isShared": True, "canDisconnect": False,
        "teamId": account["teamId"], "teamName": account["teamName"],
    } for account in calendar_accounts if account["isShared"]]
    managed_connection_ids = {account["id"] for account in shared_calendars}
    for account in accounts:
        if account["id"] in managed_connection_ids:
            account["canDisconnect"] = False
    return {"configured": all(_config().values()), "connected": bool(accounts),
            "calendarConnected": bool(calendar_accounts),
            "calendarAccountCount": len(calendar_accounts),
            "email": accounts[0]["email"] if accounts else (shared_calendars[0]["email"] if shared_calendars else ""),
            "accounts": accounts, "sharedCalendars": shared_calendars,
            "emailComposeEnabled": "gmail.compose" in scopes}


def create_authorization() -> dict[str, str]:
    user = auth.require_current_user()
    config = _require_config()
    state = secrets.token_urlsafe(32)
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        con.execute("DELETE FROM google_calendar_oauth_states WHERE expires_at < ? OR user_id=?", (now, user["id"]))
        con.execute("INSERT INTO google_calendar_oauth_states(state,user_id,expires_at) VALUES(?,?,?)", (state, user["id"], now + 600))
        con.commit()
    query = urllib.parse.urlencode({
        "client_id": config["client_id"], "redirect_uri": config["redirect_uri"],
        "response_type": "code", "scope": " ".join(_SCOPES), "access_type": "offline",
        "prompt": "consent select_account", "include_granted_scopes": "true", "state": state,
    })
    return {"authorizationUrl": f"https://accounts.google.com/o/oauth2/v2/auth?{query}"}


def complete_authorization(query: dict[str, list[str]]) -> tuple[bool, str]:
    state = (query.get("state") or [""])[0]
    code = (query.get("code") or [""])[0]
    if not state or not code:
        return False, "Missing Google authorization response."
    config = _require_config()
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        row = con.execute("SELECT * FROM google_calendar_oauth_states WHERE state=?", (state,)).fetchone()
        con.execute("DELETE FROM google_calendar_oauth_states WHERE state=?", (state,))
        con.commit()
    if not row or row["expires_at"] < now:
        return False, "Google authorization expired. Please try again."
    tokens = _request("https://oauth2.googleapis.com/token", data={
        "client_id": config["client_id"], "client_secret": config["client_secret"],
        "code": code, "grant_type": "authorization_code", "redirect_uri": config["redirect_uri"],
    })
    access = str(tokens.get("access_token") or "")
    refresh = str(tokens.get("refresh_token") or "")
    if not access or not refresh:
        return False, "Google did not return offline Workspace access. Please reconnect."
    account_email = _google_account_email(access)
    connection_id = secrets.token_hex(16)
    _backfill_connection_emails(row["user_id"])
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        existing = con.execute(
            "SELECT id FROM google_calendar_connections WHERE user_id=? AND lower(email)=lower(?)",
            (row["user_id"], account_email),
        ).fetchone() if account_email else None
        if existing:
            connection_id = existing["id"]
            con.execute(
                "UPDATE google_calendar_connections SET access_token=?,refresh_token=?,expires_at=?,email=?,updated_at=? WHERE id=? AND user_id=?",
                (_encrypt(access), _encrypt(refresh), now + int(tokens.get("expires_in") or 3600), account_email, now,
                 connection_id, row["user_id"]),
            )
        else:
            con.execute(
                "INSERT INTO google_calendar_connections(id,user_id,access_token,refresh_token,expires_at,email,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                (connection_id, row["user_id"], _encrypt(access), _encrypt(refresh),
                 now + int(tokens.get("expires_in") or 3600), account_email, now, now),
            )
        con.execute(
            """INSERT INTO google_workspace_capabilities(user_id,scopes,updated_at) VALUES(?,?,?)
               ON CONFLICT(user_id) DO UPDATE SET scopes=excluded.scopes,updated_at=excluded.updated_at""",
            (row["user_id"], " ".join(_SCOPES), now),
        )
        con.commit()
    return True, f"{account_email or 'Google account'} connected. You can add another account or disconnect it at any time."


def _access_token(user_id: str, connection_id: str | None = None) -> str:
    config = _require_config()
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        if connection_id:
            row = con.execute(
                "SELECT * FROM google_calendar_connections WHERE user_id=? AND id=? LIMIT 1",
                (user_id, connection_id),
            ).fetchone()
        else:
            row = con.execute(
                "SELECT * FROM google_calendar_connections WHERE user_id=? ORDER BY created_at,id LIMIT 1",
                (user_id,),
            ).fetchone()
        if not row:
            raise auth.AuthError("Connect Google Calendar first.", "GOOGLE_CALENDAR_NOT_CONNECTED")
        if row["expires_at"] > int(time.time()) + 60:
            return _decrypt(row["access_token"])
        tokens = _request("https://oauth2.googleapis.com/token", data={
            "client_id": config["client_id"], "client_secret": config["client_secret"],
            "refresh_token": _decrypt(row["refresh_token"]), "grant_type": "refresh_token",
        })
        access = str(tokens.get("access_token") or "")
        con.execute("UPDATE google_calendar_connections SET access_token=?,expires_at=?,updated_at=? WHERE id=? AND user_id=?",
                    (_encrypt(access), int(time.time()) + int(tokens.get("expires_in") or 3600), int(time.time()), row["id"], user_id))
        con.commit()
        return access


def _calendar_access_token(user_id: str, connection_id: str | None = None) -> str:
    """Resolve a personal or explicitly team-shared Calendar grant."""
    if connection_id:
        with auth._connection() as con:  # noqa: SLF001
            _schema(con)
            personal = con.execute(
                "SELECT 1 FROM google_calendar_connections WHERE user_id=? AND id=?",
                (user_id, connection_id),
            ).fetchone()
        if personal:
            return _access_token(user_id, connection_id)
        account = next((item for item in _calendar_accounts(user_id) if item["id"] == connection_id), None)
        if not account:
            raise auth.AuthError("Google Calendar connection is not available in this workspace.", "GOOGLE_CALENDAR_NOT_CONNECTED")
        return _access_token(str(account["ownerUserId"]), str(account["id"]))
    accounts = _calendar_accounts(user_id)
    if accounts:
        account = accounts[0]
        return _access_token(str(account["ownerUserId"]), str(account["id"]))
    return _access_token(user_id)


def _calendar_connection_id(user_id: str, account_email: str = "") -> str | None:
    accounts = _calendar_accounts(user_id)
    requested_email = str(account_email or "").strip().lower()
    if requested_email:
        account = next((item for item in accounts if str(item["email"]).lower() == requested_email), None)
        if not account:
            raise auth.AuthError(f"Google Calendar {account_email} is not connected.", "GOOGLE_ACCOUNT_NOT_CONNECTED")
        return str(account["id"])
    return str(accounts[0]["id"]) if accounts else None


def _normalize_calendar_range(
    time_min: str,
    time_max: str,
    default_time_zone: str = "America/Chicago",
) -> tuple[str, str]:
    """Return a Google-compatible RFC3339 range from common agent date formats."""

    def parse(value: str, *, upper_bound: bool) -> datetime:
        raw = str(value or "").strip()
        if not raw:
            raise ValueError("Calendar time_min and time_max are required")
        date_only = len(raw) == 10
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(
                "Calendar dates must use YYYY-MM-DD or an ISO-8601 date and time"
            ) from exc
        if date_only and upper_bound:
            parsed += timedelta(days=1)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ZoneInfo(default_time_zone))
        return parsed.astimezone(ZoneInfo("UTC"))

    start = parse(time_min, upper_bound=False)
    end = parse(time_max, upper_bound=True)
    if end <= start:
        raise ValueError("Calendar time_max must be later than time_min")
    return (
        start.isoformat(timespec="seconds").replace("+00:00", "Z"),
        end.isoformat(timespec="seconds").replace("+00:00", "Z"),
    )


def _raw_events(user_id: str, time_min: str, time_max: str, max_results: int = 500) -> list[dict[str, Any]]:
    normalized_min, normalized_max = _normalize_calendar_range(time_min, time_max)
    query = urllib.parse.urlencode({"timeMin": normalized_min, "timeMax": normalized_max, "singleEvents": "true", "orderBy": "startTime", "maxResults": max(1, min(max_results, 2500))})
    accounts = _calendar_accounts(user_id)
    if not accounts:
        raise auth.AuthError("Connect Google Calendar first.", "GOOGLE_CALENDAR_NOT_CONNECTED")
    events: list[dict[str, Any]] = []
    for account in accounts:
        token = _access_token(str(account["ownerUserId"]), str(account["id"]))
        payload = _request(f"https://www.googleapis.com/calendar/v3/calendars/primary/events?{query}", token=token)
        for event in payload.get("items", []):
            if isinstance(event, dict) and event.get("status") != "cancelled":
                event = dict(event)
                event["_deepcanvas_connection_id"] = account["id"]
                event["_deepcanvas_account_email"] = account["email"]
                event["_deepcanvas_shared_calendar"] = bool(account["isShared"])
                events.append(event)
    return events


def _event_item(event: dict[str, Any]) -> dict[str, Any] | None:
    start = event.get("start", {})
    end = event.get("end", {})
    start_value = start.get("dateTime") or start.get("date") or ""
    end_value = end.get("dateTime") or end.get("date") or ""
    if not start_value:
        return None
    all_day = "date" in start
    attendees = [
        {"email": str(item.get("email") or ""), "displayName": str(item.get("displayName") or ""), "responseStatus": str(item.get("responseStatus") or "")}
        for item in event.get("attendees", []) if isinstance(item, dict) and item.get("email")
    ]
    connection_id = str(event.get("_deepcanvas_connection_id") or "")
    event_id = str(event.get("id") or "")
    routed_id = f"{connection_id}:{event_id}" if connection_id else event_id
    recurring_event_id = str(event.get("recurringEventId") or "")
    routed_recurring_id = (
        f"{connection_id}:{recurring_event_id}"
        if connection_id and recurring_event_id
        else recurring_event_id
    )
    return {
        "id": f"google_{routed_id}", "title": event.get("summary") or "Untitled event",
        "notes": event.get("description") or "", "kind": "event", "date": start_value[:10],
        "startTime": "" if all_day else start_value[11:16], "endTime": "" if all_day else end_value[11:16],
        "start": start_value, "end": end_value, "allDay": all_day, "location": event.get("location") or "",
        "attendees": attendees, "meetingUrl": event.get("hangoutLink") or "",
        "googleEventId": routed_id, "googleHtmlLink": event.get("htmlLink"),
        "isRecurring": bool(recurring_event_id or event.get("recurrence")),
        "googleRecurringEventId": routed_recurring_id,
        "googleConnectionId": connection_id, "googleAccountEmail": event.get("_deepcanvas_account_email") or "",
        "googleSharedCalendar": bool(event.get("_deepcanvas_shared_calendar")),
        "createdAt": event.get("created") or "", "updatedAt": event.get("updated") or "",
    }


def _routed_event_id(value: str) -> tuple[str | None, str]:
    """Split a public account-aware event id while accepting legacy bare ids."""
    raw = str(value or "").strip()
    if raw.startswith("google_"):
        raw = raw[len("google_") :]
    connection_id, separator, event_id = raw.partition(":")
    return (connection_id, event_id) if separator and connection_id and event_id else (None, raw)


def _account_token(user_id: str, connection_id: str | None) -> str:
    return _calendar_access_token(user_id, connection_id)


def list_events(time_min: str, time_max: str) -> dict[str, Any]:
    user = auth.require_current_user()
    items = [item for event in _raw_events(user["id"], time_min, time_max) if (item := _event_item(event))]
    return {"items": items}


def disconnect_account(connection_id: str) -> dict[str, Any]:
    """Remove one user's authorization without deleting any Google events."""
    user = auth.require_current_user()
    connection_id = str(connection_id or "").strip()
    if not connection_id:
        raise ValueError("A Google account connection is required")
    if any(
        account["isShared"] and account["id"] == connection_id
        for account in _calendar_accounts(user["id"])
    ):
        raise auth.AuthError(
            "This is a permanent team calendar and cannot be removed from an individual account.",
            "GOOGLE_TEAM_CALENDAR_MANAGED",
        )
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        row = con.execute(
            "SELECT refresh_token,email FROM google_calendar_connections WHERE id=? AND user_id=?",
            (connection_id, user["id"]),
        ).fetchone()
        if not row:
            raise ValueError("Google account connection was not found")
        refresh_token = _decrypt(row["refresh_token"])
        email = str(row["email"] or "Google account")
        con.execute("DELETE FROM google_calendar_connections WHERE id=? AND user_id=?", (connection_id, user["id"]))
        remaining = con.execute("SELECT count(*) AS total FROM google_calendar_connections WHERE user_id=?", (user["id"],)).fetchone()
        if not remaining or int(remaining["total"]) == 0:
            con.execute("DELETE FROM google_workspace_capabilities WHERE user_id=?", (user["id"],))
        con.commit()
    try:
        _request("https://oauth2.googleapis.com/revoke", data={"token": refresh_token}, method="POST")
    except Exception:  # Revocation is best-effort; local access is already removed.
        pass
    return {"ok": True, "disconnected": connection_id, "email": email}


def _gmail_accounts(user_id: str) -> list[Any]:
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        return con.execute(
            "SELECT id,email FROM google_calendar_connections WHERE user_id=? ORDER BY created_at,id", (user_id,)
        ).fetchall()


def _message_route(value: str) -> tuple[str | None, str]:
    connection_id, separator, message_id = str(value or "").partition(":")
    return (connection_id, message_id) if separator and connection_id and message_id else (None, str(value or ""))


def _gmail_headers(detail: dict[str, Any]) -> dict[str, str]:
    return {
        str(entry.get("name") or "").lower(): str(entry.get("value") or "")
        for entry in detail.get("payload", {}).get("headers", []) if isinstance(entry, dict)
    }


def _gmail_body(payload: dict[str, Any]) -> str:
    candidates: list[tuple[int, str]] = []
    def visit(part: dict[str, Any]) -> None:
        mime = str(part.get("mimeType") or "")
        data = str(part.get("body", {}).get("data") or "")
        if data and mime in {"text/plain", "text/html"}:
            try:
                decoded = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode(errors="replace")
                candidates.append((0 if mime == "text/plain" else 1, decoded))
            except Exception:
                pass
        for child in part.get("parts", []) or []:
            if isinstance(child, dict):
                visit(child)
    visit(payload if isinstance(payload, dict) else {})
    if not candidates:
        return ""
    candidates.sort(key=lambda item: item[0])
    return candidates[0][1].strip()[:50000]


def search_emails(query: str, max_results: int = 10) -> dict[str, Any]:
    """Search every Gmail account connected by the current user."""
    user = auth.require_current_user()
    query = str(query or "").strip()
    if not query:
        raise ValueError("An email search query is required")
    limit = max(1, min(int(max_results), 50))
    messages: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    for account in _gmail_accounts(user["id"]):
        try:
            token = _access_token(user["id"], account["id"])
            params = urllib.parse.urlencode({"q": query, "maxResults": limit})
            listing = _request(f"https://gmail.googleapis.com/gmail/v1/users/me/messages?{params}", token=token)
            for item in listing.get("messages", []):
                message_id = str(item.get("id") or "")
                if not message_id:
                    continue
                detail = _request(
                    f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{urllib.parse.quote(message_id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID&metadataHeaders=References",
                    token=token,
                )
                headers = _gmail_headers(detail)
                messages.append({
                    "id": f"{account['id']}:{message_id}", "messageId": message_id,
                    "threadId": detail.get("threadId"), "accountEmail": account["email"] or "Google account",
                    "from": headers.get("from", ""), "to": headers.get("to", ""),
                    "subject": headers.get("subject", "(no subject)"), "date": headers.get("date", ""),
                    "snippet": str(detail.get("snippet") or "")[:500],
                })
        except Exception as exc:
            errors.append({"accountEmail": str(account["email"] or "Google account"), "error": str(exc)[:240]})
    messages.sort(key=lambda item: str(item.get("date") or ""), reverse=True)
    return {"query": query, "count": len(messages[:limit]), "messages": messages[:limit],
            "accountsSearched": len(_gmail_accounts(user["id"])) - len(errors), "accountErrors": errors}


def read_email(message_id: str) -> dict[str, Any]:
    """Read a complete message from the routed Gmail account."""
    user = auth.require_current_user()
    connection_id, raw_id = _message_route(message_id)
    if not raw_id:
        raise ValueError("An email message id is required")
    token = _access_token(user["id"], connection_id)
    detail = _request(
        f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{urllib.parse.quote(raw_id)}?format=full", token=token
    )
    headers = _gmail_headers(detail)
    account = next((row for row in _gmail_accounts(user["id"]) if row["id"] == connection_id), None)
    return {"id": message_id, "threadId": detail.get("threadId"),
            "accountEmail": (account["email"] if account else "Google account"),
            "from": headers.get("from", ""), "to": headers.get("to", ""), "cc": headers.get("cc", ""),
            "subject": headers.get("subject", "(no subject)"), "date": headers.get("date", ""),
            "messageHeaderId": headers.get("message-id", ""), "references": headers.get("references", ""),
            "body": _gmail_body(detail.get("payload", {})), "snippet": str(detail.get("snippet") or "")[:500]}


def _email_connection_id(user_id: str, account_email: str = "") -> str | None:
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        if account_email:
            row = con.execute(
                "SELECT id FROM google_calendar_connections WHERE user_id=? AND lower(email)=lower(?) LIMIT 1",
                (user_id, account_email.strip()),
            ).fetchone()
            if not row:
                raise auth.AuthError(f"Google account {account_email} is not connected.", "GOOGLE_ACCOUNT_NOT_CONNECTED")
            return str(row["id"])
        rows = con.execute(
            "SELECT id FROM google_calendar_connections WHERE user_id=? ORDER BY created_at,id", (user_id,)
        ).fetchall()
    return str(rows[0]["id"]) if rows else None


def _require_email_compose(user_id: str, connection_id: str | None = None) -> str:
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        row = con.execute("SELECT scopes FROM google_workspace_capabilities WHERE user_id=?", (user_id,)).fetchone()
    if not row or "gmail.compose" not in str(row["scopes"] or ""):
        raise auth.AuthError(
            "Reconnect Google Workspace in Settings > Connections to enable controlled email drafting and sending.",
            "GOOGLE_EMAIL_RECONNECT_REQUIRED",
        )
    return _access_token(user_id, connection_id)


def _email_list(value: str) -> str:
    cleaned = ", ".join(part.strip() for part in str(value or "").split(",") if part.strip())
    if not cleaned or "\r" in cleaned or "\n" in cleaned or "@" not in cleaned:
        raise ValueError("A valid email recipient is required")
    return cleaned[:2000]


def create_email_draft(params: dict[str, Any]) -> dict[str, Any]:
    """Create a Gmail draft and issue a short-lived, exact send confirmation."""
    from jiuwenclaw.pi_agent import storage

    user = auth.require_current_user()
    reply_route = str(params.get("reply_to_message_id") or params.get("replyToMessageId") or "").strip()
    reply_connection_id, _ = _message_route(reply_route) if reply_route else (None, "")
    connection_id = reply_connection_id or _email_connection_id(
        user["id"], str(params.get("account_email") or params.get("accountEmail") or "")
    )
    token = _require_email_compose(user["id"], connection_id)
    recipient = _email_list(str(params.get("to") or ""))
    subject = str(params.get("subject") or "").strip()[:500]
    body = str(params.get("body") or "").strip()
    if not subject or not body:
        raise ValueError("Email subject and body are required")
    message = EmailMessage()
    message["To"] = recipient
    message["Subject"] = subject
    cc = str(params.get("cc") or "").strip()
    bcc = str(params.get("bcc") or "").strip()
    if cc:
        message["Cc"] = _email_list(cc)
    if bcc:
        message["Bcc"] = _email_list(bcc)
    reply_thread_id = ""
    if reply_route:
        original = read_email(reply_route)
        reply_thread_id = str(original.get("threadId") or "")
        original_header_id = str(original.get("messageHeaderId") or "")
        references = str(original.get("references") or "").strip()
        if original_header_id:
            message["In-Reply-To"] = original_header_id
            message["References"] = f"{references} {original_header_id}".strip()
    message.set_content(body)
    attachment_names: list[str] = []
    attachment_ids = params.get("attachment_ids") if isinstance(params.get("attachment_ids"), list) else []
    if len(attachment_ids) > 5:
        raise ValueError("Attach no more than five Storage files per email")
    total_bytes = 0
    for file_id in attachment_ids:
        attachment = storage.agent_get_attachment(str(file_id))
        raw = attachment["content"]
        total_bytes += len(raw)
        if total_bytes > 20 * 1024 * 1024:
            raise ValueError("Combined email attachments must be 20 MB or smaller")
        mime = str(attachment["mimeType"] or "application/octet-stream")
        maintype, subtype = mime.split("/", 1) if "/" in mime else ("application", "octet-stream")
        message.add_attachment(raw, maintype=maintype, subtype=subtype, filename=attachment["name"])
        attachment_names.append(str(attachment["name"]))
    raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode().rstrip("=")
    gmail_message: dict[str, Any] = {"raw": raw_message}
    if reply_thread_id:
        gmail_message["threadId"] = reply_thread_id
    created = _json_request("https://gmail.googleapis.com/gmail/v1/users/me/drafts", token, {"message": gmail_message})
    draft_id = str(created.get("id") or "")
    if not draft_id:
        raise auth.AuthError("Google did not create the email draft.", "GOOGLE_EMAIL_DRAFT_FAILED")
    account = next((row for row in _gmail_accounts(user["id"]) if row["id"] == connection_id), None)
    preview = {"to": recipient, "cc": cc, "bcc": bcc, "subject": subject, "body": body,
               "attachments": attachment_names, "accountEmail": account["email"] if account else "Google account",
               "connectionId": connection_id or "", "replyToMessageId": reply_route, "threadId": reply_thread_id}
    confirmation_token = secrets.token_urlsafe(32)
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        con.execute("DELETE FROM google_email_send_confirmations WHERE expires_at<? OR user_id=?", (now, user["id"]))
        con.execute(
            "INSERT INTO google_email_send_confirmations(token_hash,user_id,draft_id,preview_json,expires_at,created_at) VALUES(?,?,?,?,?,?)",
            (hashlib.sha256(confirmation_token.encode()).hexdigest(), user["id"], draft_id, json.dumps(preview), now + 900, now),
        )
        con.commit()
    return {
        "ok": True, "draftCreated": True, "draftId": draft_id, "preview": preview,
        "confirmationRequired": True, "confirmationToken": confirmation_token,
        "message": "Show the exact preview to the user and ask them to confirm sending. Do not send in this turn.",
    }


def confirm_email_send(confirmation_token: str) -> dict[str, Any]:
    user = auth.require_current_user()
    token_hash = hashlib.sha256(str(confirmation_token or "").encode()).hexdigest()
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        row = con.execute(
            "SELECT draft_id,preview_json,expires_at FROM google_email_send_confirmations WHERE token_hash=? AND user_id=?",
            (token_hash, user["id"]),
        ).fetchone()
        if not row or int(row["expires_at"]) < now:
            con.execute("DELETE FROM google_email_send_confirmations WHERE token_hash=? AND user_id=?", (token_hash, user["id"]))
            con.commit()
            raise ValueError("Email confirmation expired or was not found. Create a new draft.")
        deleted = con.execute("DELETE FROM google_email_send_confirmations WHERE token_hash=? AND user_id=?", (token_hash, user["id"]))
        con.commit()
        if deleted.rowcount != 1:
            raise ValueError("Email confirmation was already used")
    preview = json.loads(row["preview_json"])
    token = _require_email_compose(user["id"], str(preview.get("connectionId") or "") or None)
    sent = _json_request("https://gmail.googleapis.com/gmail/v1/users/me/drafts/send", token, {"id": row["draft_id"]})
    return {"ok": True, "sent": True, "messageId": sent.get("id"), "threadId": sent.get("threadId"),
            "to": preview.get("to"), "subject": preview.get("subject"), "accountEmail": preview.get("accountEmail")}


def _event_times(params: dict[str, Any]) -> tuple[dict[str, str], dict[str, str]]:
    date = str(params.get("date") or "").strip()
    date_type.fromisoformat(date)
    if bool(params.get("allDay", True)):
        return {"date": date}, {"date": (date_type.fromisoformat(date) + timedelta(days=1)).isoformat()}
    timezone = str(params.get("timeZone") or "UTC").strip()
    ZoneInfo(timezone)
    start_time = str(params.get("startTime") or "09:00")
    end_time = str(params.get("endTime") or "10:00")
    start_dt = datetime.fromisoformat(f"{date}T{start_time}:00").replace(tzinfo=ZoneInfo(timezone))
    end_dt = datetime.fromisoformat(f"{date}T{end_time}:00").replace(tzinfo=ZoneInfo(timezone))
    if end_dt <= start_dt:
        raise ValueError("Calendar event end time must be after its start time")
    return {"dateTime": start_dt.isoformat(), "timeZone": timezone}, {"dateTime": end_dt.isoformat(), "timeZone": timezone}


def _emails(values: Any) -> list[dict[str, str]]:
    raw = values if isinstance(values, list) else []
    cleaned = []
    for value in raw[:50]:
        email = str(value or "").strip().lower()
        if "@" not in email or any(char in email for char in "\r\n"):
            raise ValueError(f"Invalid attendee email: {email[:80]}")
        cleaned.append({"email": email[:254]})
    return cleaned


def _audit_calendar(user_id: str, action: str, event_id: str, summary: str, outcome: str,
                    source_type: str = "", source_id: str = "") -> None:
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        con.execute(
            "INSERT INTO google_calendar_audit(user_id,action,event_id,summary,source_type,source_id,outcome,created_at) VALUES(?,?,?,?,?,?,?,?)",
            (user_id, action[:40], event_id[:300], summary[:300], source_type[:40], source_id[:200], outcome[:40], int(time.time())),
        )
        con.commit()


def _sync_event_sources(params: dict[str, Any], event: dict[str, Any]) -> None:
    """Mirror successful appointments into the current tenant's CRM/Kanban state."""
    from jiuwenclaw.pi_agent import state as pi_state

    event_id = str(event.get("id") or "")
    link = str(event.get("htmlLink") or "")
    lead_id = str(params.get("leadId") or "").strip()
    task_id = str(params.get("taskId") or "").strip()
    if lead_id:
        crm = pi_state.load_feature("crm", default={})
        if isinstance(crm, dict):
            for lead in crm.get("leads", []):
                if isinstance(lead, dict) and str(lead.get("id") or "") == lead_id:
                    lead.update({"appointmentEventId": event_id, "appointmentUrl": link,
                                 "appointmentDate": str(params.get("date") or ""),
                                 "appointmentTime": str(params.get("startTime") or ""),
                                 "appointmentEndTime": str(params.get("endTime") or ""),
                                 "updatedAt": datetime.now().astimezone().isoformat(timespec="seconds")})
                    if str(lead.get("stage") or "").lower() not in {"won", "lost", "closed"}:
                        lead["stage"] = "set appointment"
                    pi_state.save_feature("crm", crm)
                    break
    kanban = pi_state.load_feature("kanban", default={})
    if not isinstance(kanban, dict):
        return
    if task_id:
        for task in [*kanban.get("entries", []), *kanban.get("cards", [])]:
            if isinstance(task, dict) and str(task.get("id") or "") == task_id:
                task.update({"calendarItemId": f"google_{event_id}", "googleEventId": event_id,
                             "googleHtmlLink": link, "dueDate": str(params.get("date") or ""),
                             "dueTime": str(params.get("startTime") or ""),
                             "endTime": str(params.get("endTime") or "")})
    item = _event_item(event)
    if item:
        existing = [value for value in kanban.get("calendarItems", []) if isinstance(value, dict) and value.get("googleEventId") != event_id]
        existing.append(item)
        kanban["calendarItems"] = existing
    pi_state.save_feature("kanban", kanban)


def _sync_changed_event(event_id: str, event: dict[str, Any] | None) -> None:
    from jiuwenclaw.pi_agent import state as pi_state

    crm = pi_state.load_feature("crm", default={})
    if isinstance(crm, dict):
        changed = False
        item = _event_item(event) if event else None
        for lead in crm.get("leads", []):
            if not isinstance(lead, dict) or str(lead.get("appointmentEventId") or "") != event_id:
                continue
            changed = True
            if item:
                lead.update({"appointmentDate": item.get("date", ""), "appointmentTime": item.get("startTime", ""),
                             "appointmentEndTime": item.get("endTime", ""),
                             "appointmentUrl": item.get("googleHtmlLink", ""),
                             "updatedAt": datetime.now().astimezone().isoformat(timespec="seconds")})
            else:
                for key in ("appointmentEventId", "appointmentDate", "appointmentTime", "appointmentEndTime", "appointmentUrl"):
                    lead.pop(key, None)
        if changed:
            pi_state.save_feature("crm", crm)
    kanban = pi_state.load_feature("kanban", default={})
    if not isinstance(kanban, dict):
        return
    item = _event_item(event) if event else None
    calendar_items = [value for value in kanban.get("calendarItems", []) if not isinstance(value, dict) or str(value.get("googleEventId") or "") != event_id]
    if item:
        calendar_items.append(item)
    kanban["calendarItems"] = calendar_items
    for task in [*kanban.get("entries", []), *kanban.get("cards", [])]:
        if not isinstance(task, dict) or str(task.get("googleEventId") or "") != event_id:
            continue
        if item:
            task.update({"dueDate": item.get("date", ""), "dueTime": item.get("startTime", ""),
                         "endTime": item.get("endTime", ""), "googleHtmlLink": item.get("googleHtmlLink", "")})
        else:
            task.update({"calendarItemId": None, "googleEventId": None, "googleHtmlLink": None})
    pi_state.save_feature("kanban", kanban)


def check_availability(params: dict[str, Any]) -> dict[str, Any]:
    user = auth.require_current_user()
    timezone = str(params.get("timeZone") or "America/Chicago")
    zone = ZoneInfo(timezone)
    start = datetime.fromisoformat(str(params.get("start") or ""))
    end = datetime.fromisoformat(str(params.get("end") or ""))
    start = start.replace(tzinfo=zone) if start.tzinfo is None else start.astimezone(zone)
    end = end.replace(tzinfo=zone) if end.tzinfo is None else end.astimezone(zone)
    if end <= start:
        raise ValueError("Availability end must be after start")
    events = _raw_events(user["id"], start.isoformat(), end.isoformat())
    excluded_event_id = str(params.get("excludeEventId") or "")
    conflicts = []
    for event in events:
        if excluded_event_id and str(event.get("id") or "") == excluded_event_id:
            continue
        if str(event.get("transparency") or "opaque") == "transparent":
            continue
        item = _event_item(event)
        if item:
            conflicts.append({key: item.get(key) for key in ("googleEventId", "title", "start", "end", "allDay")})
    return {"available": not conflicts, "start": start.isoformat(), "end": end.isoformat(), "timeZone": timezone,
            "conflictCount": len(conflicts), "conflicts": conflicts}


def suggest_open_slots(params: dict[str, Any]) -> dict[str, Any]:
    user = auth.require_current_user()
    timezone = str(params.get("timeZone") or "America/Chicago")
    zone = ZoneInfo(timezone)
    start_date = date_type.fromisoformat(str(params.get("startDate") or ""))
    end_date = date_type.fromisoformat(str(params.get("endDate") or params.get("startDate") or ""))
    if end_date < start_date or (end_date - start_date).days > 31:
        raise ValueError("Slot search must cover between 1 and 32 days")
    duration = max(15, min(int(params.get("durationMinutes") or 30), 480))
    increment = max(15, min(int(params.get("incrementMinutes") or 30), 120))
    work_start = str(params.get("workdayStart") or "09:00")
    work_end = str(params.get("workdayEnd") or "17:00")
    range_start = datetime.combine(start_date, datetime.min.time(), zone)
    range_end = datetime.combine(end_date + timedelta(days=1), datetime.min.time(), zone)
    busy = []
    for event in _raw_events(user["id"], range_start.isoformat(), range_end.isoformat(), 2500):
        if event.get("status") == "cancelled" or event.get("transparency") == "transparent":
            continue
        start_raw = str(event.get("start", {}).get("dateTime") or event.get("start", {}).get("date") or "")
        end_raw = str(event.get("end", {}).get("dateTime") or event.get("end", {}).get("date") or "")
        if not start_raw or not end_raw:
            continue
        event_start = datetime.fromisoformat(start_raw).replace(tzinfo=zone) if len(start_raw) == 10 else datetime.fromisoformat(start_raw).astimezone(zone)
        event_end = datetime.fromisoformat(end_raw).replace(tzinfo=zone) if len(end_raw) == 10 else datetime.fromisoformat(end_raw).astimezone(zone)
        busy.append((event_start, event_end))
    slots = []
    day = start_date
    while day <= end_date and len(slots) < max(1, min(int(params.get("maxResults") or 8), 20)):
        if day.weekday() < 5:
            cursor = datetime.fromisoformat(f"{day.isoformat()}T{work_start}:00").replace(tzinfo=zone)
            day_end = datetime.fromisoformat(f"{day.isoformat()}T{work_end}:00").replace(tzinfo=zone)
            while cursor + timedelta(minutes=duration) <= day_end and len(slots) < max(1, min(int(params.get("maxResults") or 8), 20)):
                slot_end = cursor + timedelta(minutes=duration)
                if not any(cursor < busy_end and slot_end > busy_start for busy_start, busy_end in busy):
                    slots.append({"start": cursor.isoformat(), "end": slot_end.isoformat(), "date": day.isoformat(),
                                  "startTime": cursor.strftime("%H:%M"), "endTime": slot_end.strftime("%H:%M")})
                cursor += timedelta(minutes=increment)
        day += timedelta(days=1)
    return {"timeZone": timezone, "durationMinutes": duration, "slots": slots}


def create_event(params: dict[str, Any]) -> dict[str, Any]:
    user = auth.require_current_user()
    connection_id = str(params.get("googleConnectionId") or "").strip() or None
    if not connection_id:
        connection_id = _calendar_connection_id(user["id"])
    selected_account = next(
        (item for item in _calendar_accounts(user["id"]) if item["id"] == connection_id),
        None,
    ) if connection_id else None
    token = _account_token(user["id"], connection_id)
    start, end = _event_times(params)
    if (not bool(params.get("allDay", True)) and bool(params.get("checkConflicts", False))
            and not bool(params.get("allowConflict", False))):
        conflicts = check_availability({"start": start["dateTime"], "end": end["dateTime"], "timeZone": start["timeZone"]})
        if not conflicts["available"]:
            _audit_calendar(user["id"], "create", "", str(params.get("title") or "Untitled"), "blocked_conflict")
            return {"ok": False, "conflictDetected": True, "conflicts": conflicts["conflicts"],
                    "message": "This time conflicts with an existing event. Ask the user to choose another slot or explicitly approve creating it anyway."}
    reminders = [max(0, min(int(value), 40320)) for value in (params.get("reminderMinutes") or [])][:5]
    payload: dict[str, Any] = {
        "summary": str(params.get("title") or "Untitled")[:500], "description": str(params.get("notes") or "")[:20000],
        "location": str(params.get("location") or "")[:1000], "start": start, "end": end,
        "attendees": _emails(params.get("attendees")),
        "reminders": {"useDefault": not reminders, **({"overrides": [{"method": "popup", "minutes": value} for value in reminders]} if reminders else {})},
    }
    conference = bool(params.get("addVideoMeeting"))
    if conference:
        payload["conferenceData"] = {"createRequest": {"requestId": secrets.token_urlsafe(18), "conferenceSolutionKey": {"type": "hangoutsMeet"}}}
    query = "?conferenceDataVersion=1&sendUpdates=all" if conference or payload["attendees"] else ""
    try:
        event = _json_request(f"https://www.googleapis.com/calendar/v3/calendars/primary/events{query}", token, payload)
        if connection_id:
            event["_deepcanvas_connection_id"] = connection_id
        if selected_account:
            event["_deepcanvas_account_email"] = selected_account["email"]
            event["_deepcanvas_shared_calendar"] = bool(selected_account["isShared"])
        _sync_event_sources(params, event)
        _audit_calendar(user["id"], "create", str(event.get("id") or ""), payload["summary"], "success",
                        "crm" if params.get("leadId") else "kanban" if params.get("taskId") else "",
                        str(params.get("leadId") or params.get("taskId") or ""))
    except Exception:
        _audit_calendar(user["id"], "create", "", payload["summary"], "failed")
        raise
    item = _event_item(event) or {}
    return {"ok": True, "googleEventId": event.get("id"), "googleHtmlLink": event.get("htmlLink"),
            "meetingUrl": event.get("hangoutLink") or "", "event": item}


def propose_event_change(params: dict[str, Any]) -> dict[str, Any]:
    user = auth.require_current_user()
    routed_event_id = str(params.get("eventId") or "").strip()
    connection_id, event_id = _routed_event_id(routed_event_id)
    action = str(params.get("action") or "").strip().lower()
    if not event_id or action not in {"reschedule", "cancel"}:
        raise ValueError("eventId and action (reschedule or cancel) are required")
    token = _account_token(user["id"], connection_id)
    current = _request(f"https://www.googleapis.com/calendar/v3/calendars/primary/events/{urllib.parse.quote(event_id, safe='')}", token=token)
    payload: dict[str, Any] = {}
    if action == "reschedule":
        payload["start"], payload["end"] = _event_times(params)
        availability = check_availability({"start": payload["start"]["dateTime"], "end": payload["end"]["dateTime"],
                                           "timeZone": payload["start"]["timeZone"], "excludeEventId": event_id})
    else:
        availability = None
    preview = {"action": action, "eventId": routed_event_id, "title": current.get("summary") or "Untitled event",
               "currentStart": current.get("start"), "currentEnd": current.get("end"),
               "newStart": payload.get("start"), "newEnd": payload.get("end"),
               "conflicts": availability.get("conflicts", []) if availability else []}
    confirmation_token = secrets.token_urlsafe(32)
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        con.execute("DELETE FROM google_calendar_change_confirmations WHERE expires_at<? OR user_id=?", (now, user["id"]))
        con.execute(
            "INSERT INTO google_calendar_change_confirmations(token_hash,user_id,action,event_id,payload_json,preview_json,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)",
            (hashlib.sha256(confirmation_token.encode()).hexdigest(), user["id"], action, routed_event_id,
             json.dumps(payload), json.dumps(preview), now + 900, now),
        )
        con.commit()
    _audit_calendar(user["id"], f"propose_{action}", event_id, str(preview["title"]), "pending_confirmation")
    return {"ok": True, "confirmationRequired": True, "confirmationToken": confirmation_token, "preview": preview,
            "message": "Show this exact change to the user and ask for confirmation. Do not apply it in this turn."}


def confirm_event_change(confirmation_token: str) -> dict[str, Any]:
    user = auth.require_current_user()
    token_hash = hashlib.sha256(str(confirmation_token or "").encode()).hexdigest()
    now = int(time.time())
    with auth._connection() as con:  # noqa: SLF001
        _schema(con)
        row = con.execute("SELECT * FROM google_calendar_change_confirmations WHERE token_hash=? AND user_id=?", (token_hash, user["id"])).fetchone()
        if not row or int(row["expires_at"]) < now:
            raise ValueError("Calendar confirmation expired or was not found. Create a new proposal.")
        deleted = con.execute("DELETE FROM google_calendar_change_confirmations WHERE token_hash=? AND user_id=?", (token_hash, user["id"]))
        con.commit()
        if deleted.rowcount != 1:
            raise ValueError("Calendar confirmation was already used")
    connection_id, event_id = _routed_event_id(str(row["event_id"]))
    token = _account_token(user["id"], connection_id)
    event_url = f"https://www.googleapis.com/calendar/v3/calendars/primary/events/{urllib.parse.quote(event_id, safe='')}?sendUpdates=all"
    preview = json.loads(row["preview_json"])
    try:
        if row["action"] == "cancel":
            _json_request(event_url, token, None, method="DELETE")
            _sync_changed_event(str(row["event_id"]), None)
            result = {"ok": True, "cancelled": True, "eventId": row["event_id"]}
        else:
            event = _json_request(event_url, token, json.loads(row["payload_json"]), method="PATCH")
            if connection_id:
                event["_deepcanvas_connection_id"] = connection_id
            _sync_changed_event(str(row["event_id"]), event)
            result = {"ok": True, "rescheduled": True, "event": _event_item(event)}
        _audit_calendar(user["id"], str(row["action"]), str(row["event_id"]), str(preview.get("title") or ""), "success")
        return result
    except Exception:
        _audit_calendar(user["id"], str(row["action"]), str(row["event_id"]), str(preview.get("title") or ""), "failed")
        raise


def register_google_calendar_handlers(channel: Any) -> None:
    async def state(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=connection_state())
    async def connect(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=create_authorization())
    async def events(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=list_events(str(params.get("timeMin") or ""), str(params.get("timeMax") or "")))
    async def create(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=create_event(params))
    async def availability(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=check_availability(params or {}))
    async def slots(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=suggest_open_slots(params or {}))
    async def propose_change(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=propose_event_change(params or {}))
    async def confirm_change(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=confirm_event_change(str((params or {}).get("confirmationToken") or "")))
    channel.register_method("calendar.google.state", state)
    channel.register_method("calendar.google.connect", connect)
    channel.register_method("calendar.google.events", events)
    channel.register_method("calendar.google.create", create)
    channel.register_method("calendar.google.availability", availability)
    channel.register_method("calendar.google.suggest_slots", slots)
    channel.register_method("calendar.google.propose_change", propose_change)
    channel.register_method("calendar.google.confirm_change", confirm_change)

