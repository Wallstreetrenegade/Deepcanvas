"""Database-backed Deep Canvas chat conversations, independent of JiuwenClaw history."""

from __future__ import annotations

import time
import uuid
from typing import Any

from jiuwenclaw import auth


def _now() -> int:
    return int(time.time())


def _id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


def ensure_schema() -> None:
    with auth._connection() as con:  # noqa: SLF001 - shared application database boundary
        con.executescript(
            """
            CREATE TABLE IF NOT EXISTS deepcanvas_chat_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_dc_chat_sessions_user_updated
                ON deepcanvas_chat_sessions(user_id, updated_at DESC);
            CREATE TABLE IF NOT EXISTS deepcanvas_chat_favorites (
                session_id TEXT PRIMARY KEY REFERENCES deepcanvas_chat_sessions(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_dc_chat_favorites_user
                ON deepcanvas_chat_favorites(user_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS deepcanvas_chat_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL REFERENCES deepcanvas_chat_sessions(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_dc_chat_messages_session_time
                ON deepcanvas_chat_messages(session_id, created_at, id);
            CREATE TABLE IF NOT EXISTS deepcanvas_daily_briefings (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                local_date TEXT NOT NULL,
                session_id TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                PRIMARY KEY(user_id, local_date)
            );
            """
        )
        con.commit()


def claim_daily_briefing(user_id: str, local_date: str, session_id: str) -> bool:
    """Return true exactly once per user/local day across devices and refreshes."""
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        cursor = con.execute(
            "INSERT INTO deepcanvas_daily_briefings(user_id,local_date,session_id,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id,local_date) DO NOTHING",
            (user_id, local_date, session_id, _now()),
        )
        con.commit()
        return cursor.rowcount == 1


def create_session(user_id: str, session_id: str | None = None) -> dict[str, Any]:
    ensure_schema()
    sid = (session_id or "").strip() or _id("chat")
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        row = con.execute(
            "SELECT id, title, created_at, updated_at FROM deepcanvas_chat_sessions WHERE id=? AND user_id=?",
            (sid, user_id),
        ).fetchone()
        if row:
            return dict(row)
        con.execute(
            "INSERT INTO deepcanvas_chat_sessions(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)",
            (sid, user_id, "New conversation", now, now),
        )
        con.commit()
    return {"id": sid, "title": "New conversation", "created_at": now, "updated_at": now}


def list_sessions(user_id: str, limit: int = 50) -> list[dict[str, Any]]:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        rows = con.execute(
            """SELECT s.id,s.title,s.created_at,s.updated_at,
                      CASE WHEN f.session_id IS NULL THEN 0 ELSE 1 END AS favorite
               FROM deepcanvas_chat_sessions s
               LEFT JOIN deepcanvas_chat_favorites f ON f.session_id=s.id AND f.user_id=s.user_id
               WHERE s.user_id=?
               ORDER BY favorite DESC,s.updated_at DESC LIMIT ?""",
            (user_id, max(1, min(limit, 100))),
        ).fetchall()
    return [dict(row) for row in rows]


def update_session(user_id: str, session_id: str, *, title: str | None = None, favorite: bool | None = None) -> dict[str, Any]:
    ensure_schema()
    clean_title = str(title or "").strip()[:120] if title is not None else None
    if title is not None and not clean_title:
        raise ValueError("Conversation name is required")
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        row = con.execute("SELECT id FROM deepcanvas_chat_sessions WHERE id=? AND user_id=?", (session_id, user_id)).fetchone()
        if not row:
            raise ValueError("Conversation not found")
        if clean_title is not None:
            con.execute("UPDATE deepcanvas_chat_sessions SET title=?,updated_at=? WHERE id=? AND user_id=?", (clean_title, now, session_id, user_id))
        if favorite is True:
            con.execute(
                "INSERT INTO deepcanvas_chat_favorites(session_id,user_id,created_at) VALUES(?,?,?) ON CONFLICT(session_id) DO UPDATE SET user_id=excluded.user_id,created_at=excluded.created_at",
                (session_id, user_id, now),
            )
        elif favorite is False:
            con.execute("DELETE FROM deepcanvas_chat_favorites WHERE session_id=? AND user_id=?", (session_id, user_id))
        con.commit()
        result = con.execute(
            """SELECT s.id,s.title,s.created_at,s.updated_at,CASE WHEN f.session_id IS NULL THEN 0 ELSE 1 END AS favorite
               FROM deepcanvas_chat_sessions s LEFT JOIN deepcanvas_chat_favorites f ON f.session_id=s.id AND f.user_id=s.user_id
               WHERE s.id=? AND s.user_id=?""",
            (session_id, user_id),
        ).fetchone()
    return dict(result) if result else {}


def delete_session(user_id: str, session_id: str) -> None:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        con.execute("DELETE FROM deepcanvas_chat_favorites WHERE session_id=? AND user_id=?", (session_id, user_id))
        con.execute("DELETE FROM deepcanvas_chat_messages WHERE session_id=? AND user_id=?", (session_id, user_id))
        con.execute("DELETE FROM deepcanvas_chat_sessions WHERE id=? AND user_id=?", (session_id, user_id))
        con.commit()


def messages(user_id: str, session_id: str, limit: int = 100) -> list[dict[str, Any]]:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        rows = con.execute(
            """SELECT recent.id,recent.role,recent.content,recent.created_at
               FROM (
                   SELECT m.id,m.role,m.content,m.created_at
                   FROM deepcanvas_chat_messages m
                   JOIN deepcanvas_chat_sessions s ON s.id=m.session_id
                   WHERE m.session_id=? AND m.user_id=? AND s.user_id=?
                   ORDER BY m.created_at DESC,m.id DESC LIMIT ?
               ) AS recent
               ORDER BY recent.created_at ASC,recent.id ASC""",
            (session_id, user_id, user_id, max(1, min(limit, 500))),
        ).fetchall()
    return [dict(row) for row in rows]


def append_message(user_id: str, session_id: str, role: str, content: str) -> dict[str, Any]:
    if role not in {"user", "assistant", "system"}:
        raise ValueError("Invalid chat role")
    clean = str(content or "").strip()
    if not clean:
        raise ValueError("Message content is required")
    create_session(user_id, session_id)
    now = _now()
    # Time-sortable IDs preserve exact order when multiple messages share the
    # same second-level created_at value (common during fast chat/tool turns).
    message_id = f"msg_{time.time_ns():020d}_{uuid.uuid4().hex}"
    with auth._connection() as con:  # noqa: SLF001
        con.execute(
            "INSERT INTO deepcanvas_chat_messages(id,session_id,user_id,role,content,created_at) VALUES(?,?,?,?,?,?)",
            (message_id, session_id, user_id, role, clean, now),
        )
        if role == "user":
            con.execute(
                """UPDATE deepcanvas_chat_sessions
                   SET title=CASE WHEN title='New conversation' THEN ? ELSE title END,updated_at=?
                   WHERE id=? AND user_id=?""",
                (clean[:80], now, session_id, user_id),
            )
        else:
            con.execute("UPDATE deepcanvas_chat_sessions SET updated_at=? WHERE id=? AND user_id=?", (now, session_id, user_id))
        con.commit()
    return {"id": message_id, "role": role, "content": clean, "created_at": now}


def clear_session(user_id: str, session_id: str) -> None:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        con.execute("DELETE FROM deepcanvas_chat_messages WHERE session_id=? AND user_id=?", (session_id, user_id))
        con.execute("UPDATE deepcanvas_chat_sessions SET title='New conversation',updated_at=? WHERE id=? AND user_id=?", (_now(), session_id, user_id))
        con.commit()
