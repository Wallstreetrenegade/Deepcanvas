"""Team Up invitations, feature sharing, and teammate chat."""

from __future__ import annotations

import json
import hashlib
import os
import secrets
import smtplib
import shutil
import sqlite3
import time
import uuid
from pathlib import Path
from email.message import EmailMessage
from typing import Any

from jiuwenclaw import auth
from jiuwenclaw import database
from jiuwenclaw.utils import get_user_workspace_dir


SHAREABLE_FEATURES = frozenset({
    "storage", "kanban", "crm", "project_flow", "lead_gen", "video_meeting",
})
TEAM_ROLES = frozenset({"admin", "member", "viewer"})
INVITE_TTL_SECONDS = 7 * 24 * 60 * 60


def _now() -> int:
    return int(time.time())


def _ensure_schema(con: sqlite3.Connection) -> None:
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS teams (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS team_members (
            team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            joined_at INTEGER NOT NULL,
            PRIMARY KEY (team_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS team_feature_grants (
            team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            feature TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (team_id, feature)
        );
        CREATE TABLE IF NOT EXISTS team_invites (
            id TEXT PRIMARY KEY,
            team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            invitee_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            invitee_email TEXT NOT NULL,
            features_json TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            responded_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS team_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            body TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS direct_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            body TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_team_invitee ON team_invites(invitee_user_id, status);
        CREATE INDEX IF NOT EXISTS idx_team_messages ON team_messages(team_id, id);
        CREATE INDEX IF NOT EXISTS idx_direct_messages_pair ON direct_messages(sender_user_id, recipient_user_id, id);
        CREATE TABLE IF NOT EXISTS workspace_invites (
            id TEXT PRIMARY KEY,
            team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            email TEXT NOT NULL,
            role TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            accepted_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_workspace_invites_email ON workspace_invites(email, status);
        CREATE INDEX IF NOT EXISTS idx_workspace_invites_team ON workspace_invites(team_id, status);
        """
    )
    con.commit()


def _invite_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _member_role(con: sqlite3.Connection, team_id: str, user_id: str) -> str | None:
    row = con.execute(
        "SELECT role FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user_id)
    ).fetchone()
    return str(row["role"]) if row else None


def _require_team_manager(con: sqlite3.Connection, team_id: str, user_id: str) -> str:
    role = _member_role(con, team_id, user_id)
    if role not in {"owner", "admin"}:
        raise auth.AuthError("Owner or admin access is required.", "TEAM_MANAGER_REQUIRED")
    return role


def _create_default_team(con: sqlite3.Connection, user_id: str, display_name: str) -> str:
    existing = con.execute(
        "SELECT team_id FROM team_members WHERE user_id = ? ORDER BY joined_at LIMIT 1", (user_id,)
    ).fetchone()
    if existing:
        return str(existing["team_id"])
    team_id = f"team_{uuid.uuid4().hex}"
    now = _now()
    name = f"{(display_name or 'My').strip()[:90]}'s workspace"
    con.execute(
        "INSERT INTO teams(id, name, owner_user_id, created_at) VALUES (?, ?, ?, ?)",
        (team_id, name, user_id, now),
    )
    con.execute(
        "INSERT INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
        (team_id, user_id, now),
    )
    con.executemany(
        "INSERT INTO team_feature_grants(team_id, feature, created_at) VALUES (?, ?, ?)",
        [(team_id, feature, now) for feature in sorted(SHAREABLE_FEATURES)],
    )
    return team_id


def bootstrap_user_workspace(user_id: str, email: str, display_name: str) -> str:
    """Claim a pending invitation or create a private workspace for a new signup."""
    normalized_email = (email or "").strip().lower()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        now = _now()
        invite = con.execute(
            """SELECT * FROM workspace_invites
               WHERE email = ? AND status = 'pending' AND expires_at > ?
               ORDER BY created_at DESC LIMIT 1""",
            (normalized_email, now),
        ).fetchone()
        if invite:
            con.execute(
                "INSERT OR IGNORE INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)",
                (invite["team_id"], user_id, invite["role"], now),
            )
            con.execute(
                "UPDATE workspace_invites SET status = 'accepted', accepted_at = ? WHERE id = ?",
                (now, invite["id"]),
            )
            team_id = str(invite["team_id"])
        else:
            team_id = _create_default_team(con, user_id, display_name)
        con.commit()
    return team_id


def _team_root(team_id: str) -> Path:
    path = get_user_workspace_dir() / "teams" / team_id
    path.mkdir(parents=True, exist_ok=True)
    return path


def shared_feature_dir(feature: str) -> Path | None:
    """Return the current user's shared PI directory when a feature is teamed up."""
    if feature not in SHAREABLE_FEATURES:
        return None
    user = auth.get_current_user()
    if not user:
        return None
    with auth._connection() as con:  # noqa: SLF001 - same product persistence boundary
        _ensure_schema(con)
        row = con.execute(
            """
            SELECT t.id FROM teams t
            JOIN team_members m ON m.team_id = t.id
            JOIN team_feature_grants g ON g.team_id = t.id
            WHERE m.user_id = ? AND g.feature = ?
              AND (SELECT COUNT(*) FROM team_members active WHERE active.team_id = t.id) > 1
            ORDER BY t.created_at ASC LIMIT 1
            """,
            (user["id"], feature),
        ).fetchone()
    if not row:
        return None
    path = _team_root(row["id"]) / "pi_agent"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _copy_owner_feature(team_id: str, owner_user_id: str, feature: str, *, overwrite: bool = False) -> None:
    if database.is_postgres():
        from jiuwenclaw.pi_agent.state import copy_feature_scope

        source_scope = str(get_user_workspace_dir() / "users" / owner_user_id / "pi_agent")
        target_scope = str(_team_root(team_id) / "pi_agent")
        copy_feature_scope(source_scope, target_scope, feature, overwrite=overwrite)
        return
    source = get_user_workspace_dir() / "users" / owner_user_id / "pi_agent" / f"{feature}.json"
    if not source.is_file():
        return
    target_dir = _team_root(team_id) / "pi_agent"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / source.name
    if overwrite or not target.exists():
        shutil.copy2(source, target)


def _shared_feature_conflicts(con: sqlite3.Connection, user_id: str, features: list[str]) -> list[str]:
    if not features:
        return []
    placeholders = ", ".join("?" for _ in features)
    rows = con.execute(
        f"""SELECT DISTINCT g.feature FROM team_members m
            JOIN team_feature_grants g ON g.team_id = m.team_id
            WHERE m.user_id = ? AND g.feature IN ({placeholders})""",  # noqa: S608 - placeholders only
        (user_id, *features),
    ).fetchall()
    return sorted(row["feature"] for row in rows)


def _user_summary(con: sqlite3.Connection, user_id: str) -> dict[str, str]:
    row = con.execute("SELECT id, email, display_name FROM users WHERE id = ?", (user_id,)).fetchone()
    return {"id": row["id"], "email": row["email"], "displayName": row["display_name"]} if row else {}


def _team_payload(con: sqlite3.Connection, team_id: str, current_user_id: str) -> dict[str, Any]:
    team = con.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
    members = con.execute(
        """SELECT m.user_id, m.role, m.joined_at,
                  COALESCE((SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = m.user_id), m.joined_at) AS last_active
           FROM team_members m WHERE m.team_id = ? ORDER BY m.joined_at""",
        (team_id,),
    ).fetchall()
    features = [row["feature"] for row in con.execute(
        "SELECT feature FROM team_feature_grants WHERE team_id = ? ORDER BY feature", (team_id,)
    ).fetchall()]
    pending = con.execute(
        """SELECT id, email, role, status, created_at, expires_at FROM workspace_invites
           WHERE team_id = ? AND status = 'pending' ORDER BY created_at DESC""",
        (team_id,),
    ).fetchall()
    current_role = next((str(row["role"]) for row in members if row["user_id"] == current_user_id), "member")
    return {
        "id": team["id"],
        "name": team["name"],
        "ownerUserId": team["owner_user_id"],
        "features": features,
        "members": [
            {**_user_summary(con, row["user_id"]), "role": row["role"], "joinedAt": row["joined_at"], "lastActive": row["last_active"]}
            for row in members
        ],
        "pendingInvites": [{
            "id": row["id"], "email": row["email"], "role": row["role"],
            "status": row["status"], "createdAt": row["created_at"], "expiresAt": row["expires_at"],
        } for row in pending],
        "currentRole": current_role,
        "canManage": current_role in {"owner", "admin"},
        "isOwner": team["owner_user_id"] == current_user_id,
        "createdAt": team["created_at"],
    }


def get_state() -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        if not con.execute("SELECT 1 FROM team_members WHERE user_id = ?", (user["id"],)).fetchone():
            _create_default_team(con, user["id"], user["displayName"])
            con.commit()
        team_ids = [row["team_id"] for row in con.execute(
            "SELECT team_id FROM team_members WHERE user_id = ? ORDER BY joined_at", (user["id"],)
        ).fetchall()]
        invites = con.execute(
            """
            SELECT i.*, u.display_name AS inviter_name, u.email AS inviter_email, t.name AS team_name
            FROM team_invites i JOIN users u ON u.id = i.inviter_user_id
            JOIN teams t ON t.id = i.team_id
            WHERE i.invitee_user_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC
            """,
            (user["id"],),
        ).fetchall()
        contacts = con.execute(
            """SELECT DISTINCT u.id, u.email, u.display_name
               FROM team_members mine JOIN team_members other ON other.team_id = mine.team_id
               JOIN users u ON u.id = other.user_id
               WHERE mine.user_id = ? AND other.user_id != mine.user_id
               ORDER BY u.display_name, u.email""", (user["id"],)
        ).fetchall()
        return {
            "teams": [_team_payload(con, team_id, user["id"]) for team_id in team_ids],
            "invites": [{
                "id": row["id"], "teamId": row["team_id"], "teamName": row["team_name"],
                "inviterName": row["inviter_name"], "inviterEmail": row["inviter_email"],
                "features": json.loads(row["features_json"]), "createdAt": row["created_at"],
            } for row in invites],
            "shareableFeatures": sorted(SHAREABLE_FEATURES),
            "directContacts": [{"id": row["id"], "email": row["email"], "displayName": row["display_name"]}
                               for row in contacts],
            "roles": [
                {"id": "admin", "name": "Admin", "description": "Manage members, invitations, and day-to-day workspace settings."},
                {"id": "member", "name": "Member", "description": "Create, edit, and collaborate across the workspace."},
                {"id": "viewer", "name": "Viewer", "description": "View workspace information without managing the team."},
            ],
        }


def _send_workspace_invite(email: str, team_name: str, inviter_name: str, invite_url: str) -> bool:
    host = os.getenv("DEEPCANVAS_SMTP_HOST", "").strip()
    sender = os.getenv("DEEPCANVAS_INVITE_FROM_EMAIL", "").strip()
    if not host or not sender:
        return False
    message = EmailMessage()
    message["Subject"] = f"Join {team_name} on Deep Canvas"
    message["From"] = sender
    message["To"] = email
    message.set_content(
        f"{inviter_name} invited you to join {team_name} on Deep Canvas.\n\n"
        f"Accept your invitation: {invite_url}\n\nThis secure invitation expires in 7 days."
    )
    port = int(os.getenv("DEEPCANVAS_SMTP_PORT", "587"))
    username = os.getenv("DEEPCANVAS_SMTP_USERNAME", "").strip()
    password = os.getenv("DEEPCANVAS_SMTP_PASSWORD", "")
    with smtplib.SMTP(host, port, timeout=15) as client:
        client.starttls()
        if username:
            client.login(username, password)
        client.send_message(message)
    return True


def create_workspace_invite(team_id: str, email: str, role: str = "member") -> dict[str, Any]:
    inviter = auth.require_current_user()
    normalized_email = (email or "").strip().lower()
    selected_role = role if role in TEAM_ROLES else "member"
    if not normalized_email or "@" not in normalized_email:
        raise auth.AuthError("Enter a valid email address.", "INVALID_INVITEE")
    if normalized_email == inviter["email"]:
        raise auth.AuthError("You are already a member of this workspace.", "SELF_INVITE")
    token = secrets.token_urlsafe(32)
    invite_id = f"winv_{uuid.uuid4().hex}"
    now = _now()
    expires_at = now + INVITE_TTL_SECONDS
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_team_manager(con, team_id, inviter["id"])
        team = con.execute("SELECT name FROM teams WHERE id = ?", (team_id,)).fetchone()
        existing_user = con.execute("SELECT id FROM users WHERE email = ?", (normalized_email,)).fetchone()
        if existing_user and con.execute(
            "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, existing_user["id"])
        ).fetchone():
            raise auth.AuthError("That person is already a member.", "ALREADY_A_MEMBER")
        con.execute(
            "UPDATE workspace_invites SET status = 'revoked' WHERE team_id = ? AND email = ? AND status = 'pending'",
            (team_id, normalized_email),
        )
        con.execute(
            """INSERT INTO workspace_invites
               (id, team_id, inviter_user_id, email, role, token_hash, status, created_at, expires_at)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)""",
            (invite_id, team_id, inviter["id"], normalized_email, selected_role, _invite_hash(token), now, expires_at),
        )
        con.commit()
    base_url = os.getenv("DEEPCANVAS_PUBLIC_URL", "https://deepcanvasai.dev").rstrip("/")
    invite_url = f"{base_url}/?invite={token}"
    email_sent = False
    try:
        email_sent = _send_workspace_invite(normalized_email, str(team["name"]), inviter["displayName"], invite_url)
    except Exception:
        email_sent = False
    return {"inviteId": invite_id, "email": normalized_email, "role": selected_role,
            "expiresAt": expires_at, "inviteUrl": invite_url, "emailSent": email_sent}


def revoke_workspace_invite(team_id: str, invite_id: str) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_team_manager(con, team_id, user["id"])
        result = con.execute(
            "UPDATE workspace_invites SET status = 'revoked' WHERE id = ? AND team_id = ? AND status = 'pending'",
            (invite_id, team_id),
        )
        if result.rowcount != 1:
            raise auth.AuthError("Invitation not found or already closed.", "INVITE_NOT_FOUND")
        con.commit()
    return {"revoked": True, "inviteId": invite_id}


def accept_workspace_invite(token: str) -> dict[str, Any]:
    user = auth.require_current_user()
    if not token:
        raise auth.AuthError("Invitation token is missing.", "INVITE_NOT_FOUND")
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        invite = con.execute(
            "SELECT * FROM workspace_invites WHERE token_hash = ? AND status = 'pending'",
            (_invite_hash(token),),
        ).fetchone()
        if not invite or int(invite["expires_at"]) <= now:
            raise auth.AuthError("This invitation has expired or is no longer available.", "INVITE_EXPIRED")
        if str(invite["email"]).lower() != str(user["email"]).lower():
            raise auth.AuthError(f"Sign in as {invite['email']} to accept this invitation.", "INVITE_EMAIL_MISMATCH")
        # If this account only owns the untouched automatic signup workspace,
        # release that shell so the invited company becomes its primary tenant.
        disposable = con.execute(
            """SELECT t.id FROM teams t JOIN team_members m ON m.team_id = t.id
               WHERE m.user_id = ? AND m.role = 'owner' AND t.owner_user_id = ?
                 AND t.name LIKE ?
                 AND (SELECT COUNT(*) FROM team_members x WHERE x.team_id = t.id) = 1
               ORDER BY t.created_at DESC LIMIT 1""",
            (user["id"], user["id"], "%\'s workspace"),
        ).fetchone()
        if disposable:
            con.execute("DELETE FROM teams WHERE id = ?", (disposable["id"],))
        con.execute(
            "INSERT OR IGNORE INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)",
            (invite["team_id"], user["id"], invite["role"], now),
        )
        con.execute(
            "UPDATE workspace_invites SET status = 'accepted', accepted_at = ? WHERE id = ?",
            (now, invite["id"]),
        )
        con.commit()
    return {"accepted": True, "teamId": invite["team_id"]}


def update_member_role(team_id: str, member_user_id: str, role: str) -> dict[str, Any]:
    user = auth.require_current_user()
    selected_role = role if role in TEAM_ROLES else "member"
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        manager_role = _require_team_manager(con, team_id, user["id"])
        current = _member_role(con, team_id, member_user_id)
        if not current:
            raise auth.AuthError("Team member not found.", "MEMBER_NOT_FOUND")
        if current == "owner" or (manager_role == "admin" and current == "admin"):
            raise auth.AuthError("Only the workspace owner can change that role.", "ROLE_CHANGE_DENIED")
        con.execute(
            "UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?",
            (selected_role, team_id, member_user_id),
        )
        con.commit()
    return {"teamId": team_id, "userId": member_user_id, "role": selected_role}


def create_team(name: str, features: list[str]) -> dict[str, Any]:
    """Create an isolated company workspace owned by the current user."""
    owner = auth.require_current_user()
    clean_name = (name or "").strip()[:120]
    selected = sorted({str(feature) for feature in features if str(feature) in SHAREABLE_FEATURES})
    if not clean_name:
        raise auth.AuthError("Enter a company or team name.", "TEAM_NAME_REQUIRED")
    if not selected:
        raise auth.AuthError("Select at least one shared workspace.", "NO_FEATURES")
    team_id = f"team_{uuid.uuid4().hex}"
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        conflicts = _shared_feature_conflicts(con, owner["id"], selected)
        if conflicts:
            raise auth.AuthError(
                f"Already assigned to another company workspace: {', '.join(conflicts)}.",
                "FEATURE_ALREADY_SHARED",
            )
        con.execute(
            "INSERT INTO teams(id, name, owner_user_id, created_at) VALUES (?, ?, ?, ?)",
            (team_id, clean_name, owner["id"], now),
        )
        con.execute(
            "INSERT INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
            (team_id, owner["id"], now),
        )
        con.executemany(
            "INSERT INTO team_feature_grants(team_id, feature, created_at) VALUES (?, ?, ?)",
            [(team_id, feature, now) for feature in selected],
        )
        con.commit()
    for feature in selected:
        _copy_owner_feature(team_id, owner["id"], feature)
    return {"teamId": team_id, "name": clean_name, "features": selected}


def invite_to_team(team_id: str, email: str) -> dict[str, Any]:
    """Invite an existing Deep Canvas account into an owner's company workspace."""
    inviter = auth.require_current_user()
    normalized_email = (email or "").strip().lower()
    if not normalized_email or normalized_email == inviter["email"]:
        raise auth.AuthError("Enter a teammate's Deep Canvas email.", "INVALID_INVITEE")
    invite_id = f"inv_{uuid.uuid4().hex}"
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        team = con.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        if not team or team["owner_user_id"] != inviter["id"]:
            raise auth.AuthError("Only the company owner can invite members.", "TEAM_OWNER_REQUIRED")
        invitee = con.execute("SELECT * FROM users WHERE email = ?", (normalized_email,)).fetchone()
        if not invitee:
            raise auth.AuthError("That person needs a Deep Canvas account before you can invite them.", "USER_NOT_FOUND")
        if con.execute(
            "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, invitee["id"])
        ).fetchone():
            raise auth.AuthError("That person is already a member of this company.", "ALREADY_A_MEMBER")
        features = [row["feature"] for row in con.execute(
            "SELECT feature FROM team_feature_grants WHERE team_id = ? ORDER BY feature", (team_id,)
        ).fetchall()]
        conflicts = _shared_feature_conflicts(con, invitee["id"], features)
        if conflicts:
            raise auth.AuthError(
                f"That account already belongs to another company workspace for: {', '.join(conflicts)}.",
                "FEATURE_ALREADY_SHARED",
            )
        con.execute(
            "DELETE FROM team_invites WHERE team_id = ? AND invitee_user_id = ? AND status = 'pending'",
            (team_id, invitee["id"]),
        )
        con.execute(
            """INSERT INTO team_invites(id, team_id, inviter_user_id, invitee_user_id, invitee_email,
               features_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)""",
            (invite_id, team_id, inviter["id"], invitee["id"], normalized_email, json.dumps(features), now),
        )
        con.commit()
    return {"inviteId": invite_id, "teamId": team_id, "features": features}


def rename_team(team_id: str, name: str) -> dict[str, Any]:
    user = auth.require_current_user()
    clean_name = (name or "").strip()[:120]
    if not clean_name:
        raise auth.AuthError("Enter a company name.", "TEAM_NAME_REQUIRED")
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        result = con.execute(
            "UPDATE teams SET name = ? WHERE id = ? AND owner_user_id = ?",
            (clean_name, team_id, user["id"]),
        )
        if result.rowcount != 1:
            raise auth.AuthError("Only the company owner can rename it.", "TEAM_OWNER_REQUIRED")
        con.commit()
    return {"teamId": team_id, "name": clean_name}


def remove_team_member(team_id: str, user_id: str) -> dict[str, Any]:
    owner = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        team = con.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        manager_role = _require_team_manager(con, team_id, owner["id"])
        target_role = _member_role(con, team_id, user_id)
        if not team or not target_role:
            raise auth.AuthError("Team member not found.", "MEMBER_NOT_FOUND")
        if user_id == team["owner_user_id"]:
            raise auth.AuthError("The company owner cannot remove themselves.", "OWNER_REMOVE_DENIED")
        if manager_role == "admin" and target_role == "admin":
            raise auth.AuthError("Only the workspace owner can remove another admin.", "MEMBER_REMOVE_DENIED")
        result = con.execute(
            "DELETE FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user_id)
        )
        if result.rowcount != 1:
            raise auth.AuthError("Team member not found.", "MEMBER_NOT_FOUND")
        con.execute(
            "DELETE FROM team_invites WHERE team_id = ? AND invitee_user_id = ? AND status = 'pending'",
            (team_id, user_id),
        )
        con.commit()
    return {"teamId": team_id, "userId": user_id, "removed": True}


def create_invite(email: str, features: list[str]) -> dict[str, Any]:
    inviter = auth.require_current_user()
    normalized_email = (email or "").strip().lower()
    selected = sorted({str(feature) for feature in features if str(feature) in SHAREABLE_FEATURES})
    if not selected:
        raise auth.AuthError("Select at least one feature to share.", "NO_FEATURES")
    if normalized_email == inviter["email"]:
        raise auth.AuthError("You cannot invite your own account.", "SELF_INVITE")
    now = _now()
    team_id = f"team_{uuid.uuid4().hex}"
    invite_id = f"inv_{uuid.uuid4().hex}"
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        invitee = con.execute("SELECT * FROM users WHERE email = ?", (normalized_email,)).fetchone()
        if not invitee:
            raise auth.AuthError("That person needs a Deep Canvas account before you can invite them.", "USER_NOT_FOUND")
        conflicts = _shared_feature_conflicts(con, inviter["id"], selected)
        if conflicts:
            raise auth.AuthError(
                f"Already shared with another team: {', '.join(conflicts)}.", "FEATURE_ALREADY_SHARED"
            )
        team_name = f"{inviter['displayName']} + {invitee['display_name']}"
        con.execute("INSERT INTO teams(id, name, owner_user_id, created_at) VALUES (?, ?, ?, ?)",
                    (team_id, team_name, inviter["id"], now))
        con.execute("INSERT INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
                    (team_id, inviter["id"], now))
        con.executemany("INSERT INTO team_feature_grants(team_id, feature, created_at) VALUES (?, ?, ?)",
                        [(team_id, feature, now) for feature in selected])
        con.execute(
            """INSERT INTO team_invites(id, team_id, inviter_user_id, invitee_user_id, invitee_email,
               features_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)""",
            (invite_id, team_id, inviter["id"], invitee["id"], normalized_email, json.dumps(selected), now),
        )
        con.commit()
    for feature in selected:
        _copy_owner_feature(team_id, inviter["id"], feature)
    return {"inviteId": invite_id, "teamId": team_id, "features": selected}


def respond_to_invite(invite_id: str, accept: bool) -> dict[str, Any]:
    user = auth.require_current_user()
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        invite = con.execute(
            "SELECT * FROM team_invites WHERE id = ? AND invitee_user_id = ? AND status = 'pending'",
            (invite_id, user["id"]),
        ).fetchone()
        if not invite:
            raise auth.AuthError("Invitation not found or already answered.", "INVITE_NOT_FOUND")
        team_id = invite["team_id"]
        features = json.loads(invite["features_json"])
        if accept:
            conflicts = _shared_feature_conflicts(con, user["id"], features)
            if conflicts:
                raise auth.AuthError(
                    f"Already shared with another team: {', '.join(conflicts)}.", "FEATURE_ALREADY_SHARED"
                )
            # Team state is authoritative once the company exists. Never let a
            # later member acceptance replace work already done by teammates.
            for feature in features:
                _copy_owner_feature(team_id, invite["inviter_user_id"], feature, overwrite=False)
        status = "accepted" if accept else "declined"
        con.execute("UPDATE team_invites SET status = ?, responded_at = ? WHERE id = ?", (status, now, invite_id))
        if accept:
            con.execute(
                "INSERT OR IGNORE INTO team_members(team_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)",
                (team_id, user["id"], now),
            )
        else:
            # Preserve established multi-member companies. A declined legacy
            # one-to-one invitation may release its unused shell.
            member_count = con.execute(
                "SELECT COUNT(*) AS count FROM team_members WHERE team_id = ?", (team_id,)
            ).fetchone()["count"]
            accepted_count = con.execute(
                "SELECT COUNT(*) AS count FROM team_invites WHERE team_id = ? AND status = 'accepted'", (team_id,)
            ).fetchone()["count"]
            if int(member_count) <= 1 and int(accepted_count) == 0:
                con.execute("DELETE FROM teams WHERE id = ?", (team_id,))
        con.commit()
    return {"accepted": accept, "teamId": team_id}


def list_messages(team_id: str, after_id: int = 0) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        member = con.execute("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user["id"])).fetchone()
        if not member:
            raise auth.AuthError("You are not a member of that team.", "TEAM_ACCESS_DENIED")
        rows = con.execute(
            """SELECT m.id, m.body, m.created_at, m.sender_user_id, u.display_name, u.email
               FROM team_messages m JOIN users u ON u.id = m.sender_user_id
               WHERE m.team_id = ? AND m.id > ? ORDER BY m.id ASC LIMIT 250""",
            (team_id, max(0, int(after_id))),
        ).fetchall()
    return {"messages": [{
        "id": row["id"], "body": row["body"], "createdAt": row["created_at"],
        "senderUserId": row["sender_user_id"], "senderName": row["display_name"], "senderEmail": row["email"],
    } for row in rows]}


def send_message(team_id: str, body: str) -> dict[str, Any]:
    user = auth.require_current_user()
    clean = (body or "").strip()
    if not clean:
        raise auth.AuthError("Message cannot be empty.", "EMPTY_MESSAGE")
    if len(clean) > 4000:
        raise auth.AuthError("Message is too long.", "MESSAGE_TOO_LONG")
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        member = con.execute("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user["id"])).fetchone()
        if not member:
            raise auth.AuthError("You are not a member of that team.", "TEAM_ACCESS_DENIED")
        cursor = con.execute("INSERT INTO team_messages(team_id, sender_user_id, body, created_at) VALUES (?, ?, ?, ?)",
                             (team_id, user["id"], clean, now))
        con.commit()
        message_id = cursor.lastrowid
    return {"id": message_id, "body": clean, "createdAt": now, "senderUserId": user["id"],
            "senderName": user["displayName"], "senderEmail": user["email"]}


def update_message(team_id: str, message_id: int, body: str) -> dict[str, Any]:
    user = auth.require_current_user()
    clean = (body or "").strip()
    if not clean:
        raise auth.AuthError("Message cannot be empty.", "EMPTY_MESSAGE")
    if len(clean) > 4000:
        raise auth.AuthError("Message is too long.", "MESSAGE_TOO_LONG")
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        member = con.execute(
            "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user["id"])
        ).fetchone()
        if not member:
            raise auth.AuthError("You are not a member of that team.", "TEAM_ACCESS_DENIED")
        cursor = con.execute(
            "UPDATE team_messages SET body = ? WHERE id = ? AND team_id = ? AND sender_user_id = ?",
            (clean, int(message_id), team_id, user["id"]),
        )
        if cursor.rowcount != 1:
            raise auth.AuthError("You can only edit your own messages.", "MESSAGE_EDIT_DENIED")
        con.commit()
    return {"id": int(message_id), "body": clean}


def delete_message(team_id: str, message_id: int) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        member = con.execute(
            "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user["id"])
        ).fetchone()
        if not member:
            raise auth.AuthError("You are not a member of that team.", "TEAM_ACCESS_DENIED")
        cursor = con.execute(
            "DELETE FROM team_messages WHERE id = ? AND team_id = ? AND sender_user_id = ?",
            (int(message_id), team_id, user["id"]),
        )
        if cursor.rowcount != 1:
            raise auth.AuthError("You can only delete your own messages.", "MESSAGE_DELETE_DENIED")
        con.commit()
    return {"deleted": True, "id": int(message_id)}


def clear_messages(team_id: str) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        member = con.execute(
            "SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?", (team_id, user["id"])
        ).fetchone()
        if not member:
            raise auth.AuthError("You are not a member of that team.", "TEAM_ACCESS_DENIED")
        cursor = con.execute("DELETE FROM team_messages WHERE team_id = ?", (team_id,))
        con.commit()
    return {"cleared": True, "deletedCount": cursor.rowcount}


def _require_connected_teammate(con: sqlite3.Connection, user_id: str, teammate_id: str) -> sqlite3.Row:
    teammate = con.execute(
        """SELECT DISTINCT u.id, u.email, u.display_name FROM users u
           JOIN team_members other ON other.user_id = u.id
           JOIN team_members mine ON mine.team_id = other.team_id
           WHERE mine.user_id = ? AND u.id = ? AND u.id != ?""",
        (user_id, teammate_id, user_id),
    ).fetchone()
    if not teammate:
        raise auth.AuthError("Private messages are limited to connected teammates.", "DIRECT_ACCESS_DENIED")
    return teammate


def list_direct_messages(teammate_id: str, after_id: int = 0) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_connected_teammate(con, user["id"], teammate_id)
        rows = con.execute(
            """SELECT m.id, m.body, m.created_at, m.sender_user_id, u.display_name, u.email
               FROM direct_messages m JOIN users u ON u.id = m.sender_user_id
               WHERE ((m.sender_user_id = ? AND m.recipient_user_id = ?)
                  OR (m.sender_user_id = ? AND m.recipient_user_id = ?))
                 AND m.id > ? ORDER BY m.id ASC LIMIT 250""",
            (user["id"], teammate_id, teammate_id, user["id"], max(0, int(after_id))),
        ).fetchall()
    return {"messages": [{
        "id": row["id"], "body": row["body"], "createdAt": row["created_at"],
        "senderUserId": row["sender_user_id"], "senderName": row["display_name"], "senderEmail": row["email"],
    } for row in rows]}


def send_direct_message(teammate_id: str, body: str) -> dict[str, Any]:
    user = auth.require_current_user()
    clean = (body or "").strip()
    if not clean:
        raise auth.AuthError("Message cannot be empty.", "EMPTY_MESSAGE")
    if len(clean) > 4000:
        raise auth.AuthError("Message is too long.", "MESSAGE_TOO_LONG")
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_connected_teammate(con, user["id"], teammate_id)
        cursor = con.execute(
            "INSERT INTO direct_messages(sender_user_id, recipient_user_id, body, created_at) VALUES (?, ?, ?, ?)",
            (user["id"], teammate_id, clean, now),
        )
        con.commit()
    return {"id": cursor.lastrowid, "body": clean, "createdAt": now, "senderUserId": user["id"],
            "senderName": user["displayName"], "senderEmail": user["email"]}


def update_direct_message(teammate_id: str, message_id: int, body: str) -> dict[str, Any]:
    user = auth.require_current_user()
    clean = (body or "").strip()
    if not clean:
        raise auth.AuthError("Message cannot be empty.", "EMPTY_MESSAGE")
    if len(clean) > 4000:
        raise auth.AuthError("Message is too long.", "MESSAGE_TOO_LONG")
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_connected_teammate(con, user["id"], teammate_id)
        cursor = con.execute(
            """UPDATE direct_messages SET body = ?
               WHERE id = ? AND sender_user_id = ? AND recipient_user_id = ?""",
            (clean, int(message_id), user["id"], teammate_id),
        )
        if cursor.rowcount != 1:
            raise auth.AuthError("You can only edit your own messages.", "MESSAGE_EDIT_DENIED")
        con.commit()
    return {"id": int(message_id), "body": clean}


def delete_direct_message(teammate_id: str, message_id: int) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_connected_teammate(con, user["id"], teammate_id)
        cursor = con.execute(
            "DELETE FROM direct_messages WHERE id = ? AND sender_user_id = ? AND recipient_user_id = ?",
            (int(message_id), user["id"], teammate_id),
        )
        if cursor.rowcount != 1:
            raise auth.AuthError("You can only delete your own messages.", "MESSAGE_DELETE_DENIED")
        con.commit()
    return {"deleted": True, "id": int(message_id)}


def clear_direct_messages(teammate_id: str) -> dict[str, Any]:
    user = auth.require_current_user()
    with auth._connection() as con:  # noqa: SLF001
        _ensure_schema(con)
        _require_connected_teammate(con, user["id"], teammate_id)
        cursor = con.execute(
            """DELETE FROM direct_messages
               WHERE (sender_user_id = ? AND recipient_user_id = ?)
                  OR (sender_user_id = ? AND recipient_user_id = ?)""",
            (user["id"], teammate_id, teammate_id, user["id"]),
        )
        con.commit()
    return {"cleared": True, "deletedCount": cursor.rowcount}


def register_team_up_handlers(channel: Any) -> None:
    async def state_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        await channel.send_response(ws, req_id, ok=True, payload=get_state())

    async def invite_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        team_id = str((params or {}).get("teamId") or "")
        payload = (
            invite_to_team(team_id, str((params or {}).get("email") or ""))
            if team_id
            else create_invite(str((params or {}).get("email") or ""), list((params or {}).get("features") or []))
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def workspace_invite_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = create_workspace_invite(
            str((params or {}).get("teamId") or ""), str((params or {}).get("email") or ""),
            str((params or {}).get("role") or "member"),
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def revoke_invite_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = revoke_workspace_invite(
            str((params or {}).get("teamId") or ""), str((params or {}).get("inviteId") or "")
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def member_role_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = update_member_role(
            str((params or {}).get("teamId") or ""), str((params or {}).get("userId") or ""),
            str((params or {}).get("role") or "member"),
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def accept_workspace_invite_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = accept_workspace_invite(str((params or {}).get("token") or ""))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def create_team_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = create_team(
            str((params or {}).get("name") or ""), list((params or {}).get("features") or [])
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def rename_team_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = rename_team(
            str((params or {}).get("teamId") or ""), str((params or {}).get("name") or "")
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def remove_member_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = remove_team_member(
            str((params or {}).get("teamId") or ""), str((params or {}).get("userId") or "")
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def respond_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = respond_to_invite(str((params or {}).get("inviteId") or ""), bool((params or {}).get("accept")))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def messages_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = list_messages(str((params or {}).get("teamId") or ""), int((params or {}).get("afterId") or 0))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def send_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = send_message(str((params or {}).get("teamId") or ""), str((params or {}).get("body") or ""))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def direct_messages_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = list_direct_messages(str((params or {}).get("userId") or ""), int((params or {}).get("afterId") or 0))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def direct_send_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = send_direct_message(str((params or {}).get("userId") or ""), str((params or {}).get("body") or ""))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def update_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = update_message(
            str((params or {}).get("teamId") or ""), int((params or {}).get("messageId") or 0),
            str((params or {}).get("body") or ""),
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def delete_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = delete_message(
            str((params or {}).get("teamId") or ""), int((params or {}).get("messageId") or 0)
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def clear_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = clear_messages(str((params or {}).get("teamId") or ""))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def direct_update_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = update_direct_message(
            str((params or {}).get("userId") or ""), int((params or {}).get("messageId") or 0),
            str((params or {}).get("body") or ""),
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def direct_delete_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = delete_direct_message(
            str((params or {}).get("userId") or ""), int((params or {}).get("messageId") or 0)
        )
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    async def direct_clear_handler(ws, req_id, params, session_id):  # noqa: ANN001, ARG001
        payload = clear_direct_messages(str((params or {}).get("userId") or ""))
        await channel.send_response(ws, req_id, ok=True, payload=payload)

    channel.register_method("team_up.state", state_handler)
    channel.register_method("team_up.create_team", create_team_handler)
    channel.register_method("team_up.invite", invite_handler)
    channel.register_method("team_up.workspace_invite", workspace_invite_handler)
    channel.register_method("team_up.revoke_invite", revoke_invite_handler)
    channel.register_method("team_up.member_role", member_role_handler)
    channel.register_method("team_up.accept_workspace_invite", accept_workspace_invite_handler)
    channel.register_method("team_up.rename_team", rename_team_handler)
    channel.register_method("team_up.remove_member", remove_member_handler)
    channel.register_method("team_up.respond", respond_handler)
    channel.register_method("team_up.messages", messages_handler)
    channel.register_method("team_up.send", send_handler)
    channel.register_method("team_up.direct_messages", direct_messages_handler)
    channel.register_method("team_up.direct_send", direct_send_handler)
    channel.register_method("team_up.message_update", update_handler)
    channel.register_method("team_up.message_delete", delete_handler)
    channel.register_method("team_up.messages_clear", clear_handler)
    channel.register_method("team_up.direct_message_update", direct_update_handler)
    channel.register_method("team_up.direct_message_delete", direct_delete_handler)
    channel.register_method("team_up.direct_messages_clear", direct_clear_handler)

