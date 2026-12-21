"""Durable, user-isolated memory for Chappie conversations."""

from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from typing import Any

from jiuwenclaw import auth, slim_chat

_WORD_RE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{2,}")
_SECRET_RE = re.compile(
    r"(?i)((api[_ -]?key|password|passcode|secret|access[_ -]?token|refresh[_ -]?token|private[_ -]?key)\s*(is|[:=])|"
    r"\bsk-[a-z0-9_-]{12,}\b|\beyJ[a-z0-9_-]{12,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b|"
    r"\b(?:\d[ -]*?){13,19}\b)"
)
_KINDS = frozenset({"preference", "profile", "decision", "project", "workflow", "relationship", "goal"})


def _now() -> int:
    return int(time.time())


def ensure_schema() -> None:
    with auth._connection() as con:  # noqa: SLF001
        con.executescript(
            """
            CREATE TABLE IF NOT EXISTS deepcanvas_memory_items (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                kind TEXT NOT NULL,
                content TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                source_session_id TEXT,
                confidence INTEGER NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                last_used_at INTEGER NOT NULL,
                UNIQUE(user_id, content_hash)
            );
            CREATE INDEX IF NOT EXISTS idx_dc_memory_user_active
                ON deepcanvas_memory_items(user_id, active, updated_at);
            CREATE TABLE IF NOT EXISTS deepcanvas_session_memory (
                session_id TEXT PRIMARY KEY REFERENCES deepcanvas_chat_sessions(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                summary TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_dc_session_memory_user
                ON deepcanvas_session_memory(user_id, updated_at);
            """
        )
        con.commit()


def _tokens(value: str) -> set[str]:
    ignored = {"the", "and", "that", "this", "with", "from", "have", "your", "you", "for", "are", "was", "were", "what", "when"}
    return {word.lower() for word in _WORD_RE.findall(value or "") if word.lower() not in ignored}


def _safe_memory(value: str) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()[:1200]
    if not text or _SECRET_RE.search(text):
        return ""
    return text


def build_context(user_id: str, session_id: str, query: str) -> str:
    """Retrieve durable memories, summaries, and relevant excerpts across chats."""
    ensure_schema()
    query_tokens = _tokens(query)
    with auth._connection() as con:  # noqa: SLF001
        memories = con.execute(
            """SELECT id,kind,content,confidence,updated_at FROM deepcanvas_memory_items
               WHERE user_id=? AND active=1 ORDER BY updated_at DESC LIMIT 250""",
            (user_id,),
        ).fetchall()
        summaries = con.execute(
            """SELECT sm.session_id,sm.summary,sm.updated_at,s.title
               FROM deepcanvas_session_memory sm
               JOIN deepcanvas_chat_sessions s ON s.id=sm.session_id
               WHERE sm.user_id=? AND sm.session_id<>?
               ORDER BY sm.updated_at DESC LIMIT 80""",
            (user_id, session_id),
        ).fetchall()
        excerpts = con.execute(
            """SELECT m.session_id,m.role,m.content,m.created_at,s.title
               FROM deepcanvas_chat_messages m JOIN deepcanvas_chat_sessions s ON s.id=m.session_id
               WHERE m.user_id=? AND m.session_id<>?
               ORDER BY m.created_at DESC LIMIT 600""",
            (user_id, session_id),
        ).fetchall()

    def score(text: str, recency: int, confidence: int = 70) -> float:
        overlap = len(query_tokens & _tokens(text))
        freshness = max(0.0, 30.0 - recency / 86_400) / 30.0
        return overlap * 12 + confidence / 20 + freshness

    now = _now()
    ranked_memories = sorted(memories, key=lambda row: score(row["content"], now - int(row["updated_at"]), int(row["confidence"])), reverse=True)[:12]
    ranked_summaries = sorted(summaries, key=lambda row: score(row["summary"], now - int(row["updated_at"])), reverse=True)[:5]
    ranked_excerpts = sorted(excerpts, key=lambda row: score(row["content"], now - int(row["created_at"])), reverse=True)
    if query_tokens:
        ranked_excerpts = [row for row in ranked_excerpts if query_tokens & _tokens(row["content"])][:8]
    else:
        ranked_excerpts = ranked_excerpts[:4]

    if ranked_memories:
        ids = [row["id"] for row in ranked_memories]
        with auth._connection() as con:  # noqa: SLF001
            con.executemany("UPDATE deepcanvas_memory_items SET last_used_at=? WHERE id=? AND user_id=?", [(now, item_id, user_id) for item_id in ids])
            con.commit()

    sections: list[str] = []
    if ranked_memories:
        sections.append("Durable user memory:\n" + "\n".join(f"- [{row['kind']}] {row['content']}" for row in ranked_memories))
    if ranked_summaries:
        sections.append("Relevant prior conversation summaries:\n" + "\n".join(f"- {row['title']}: {row['summary']}" for row in ranked_summaries))
    if ranked_excerpts:
        sections.append("Relevant historical excerpts:\n" + "\n".join(f"- {row['title']} ({row['role']}): {str(row['content'])[:700]}" for row in ranked_excerpts))
    return "\n\n".join(sections)[:14_000]


def consolidation_prompt(user_id: str, session_id: str, user_message: str, assistant_message: str) -> list[dict[str, str]]:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        row = con.execute(
            "SELECT summary FROM deepcanvas_session_memory WHERE user_id=? AND session_id=?",
            (user_id, session_id),
        ).fetchone()
    prior = str(row["summary"] if row else "")[:5000]
    instruction = (
        "You maintain long-term assistant memory. Return only valid JSON with keys summary and memories. "
        "summary is a concise evolving summary of objectives, work completed, unresolved issues, and commitments. "
        "memories is an array of stable facts worth remembering across future chats, each with kind, content, confidence (0-100). "
        "Allowed kinds: preference, profile, decision, project, workflow, relationship, goal. "
        "Do not save passwords, keys, tokens, financial account data, authentication codes, medical data, or incidental one-time details. "
        "Do not infer facts not explicitly supported. Use at most 6 memories."
    )
    payload = {"prior_summary": prior, "user_message": user_message[-8000:], "assistant_message": assistant_message[-8000:]}
    return [{"role": "system", "content": instruction}, {"role": "user", "content": json.dumps(payload, ensure_ascii=False)}]


def save_consolidation(user_id: str, session_id: str, value: dict[str, Any]) -> None:
    ensure_schema()
    summary = _safe_memory(str(value.get("summary") or ""))[:5000]
    memories = value.get("memories") if isinstance(value.get("memories"), list) else []
    now = _now()
    with auth._connection() as con:  # noqa: SLF001
        if summary:
            con.execute(
                """INSERT INTO deepcanvas_session_memory(session_id,user_id,summary,updated_at) VALUES(?,?,?,?)
                   ON CONFLICT(session_id) DO UPDATE SET summary=excluded.summary,updated_at=excluded.updated_at""",
                (session_id, user_id, summary, now),
            )
        for raw in memories[:6]:
            if not isinstance(raw, dict):
                continue
            content = _safe_memory(str(raw.get("content") or ""))
            kind = str(raw.get("kind") or "project").lower()
            if not content or kind not in _KINDS:
                continue
            try:
                confidence = max(0, min(int(raw.get("confidence") or 70), 100))
            except (TypeError, ValueError):
                confidence = 70
            digest = hashlib.sha256(f"{kind}:{content.lower()}".encode()).hexdigest()
            con.execute(
                """INSERT INTO deepcanvas_memory_items
                   (id,user_id,kind,content,content_hash,source_session_id,confidence,active,created_at,updated_at,last_used_at)
                   VALUES(?,?,?,?,?,?,?,1,?,?,?)
                   ON CONFLICT(user_id,content_hash) DO UPDATE SET confidence=excluded.confidence,active=1,updated_at=excluded.updated_at""",
                (f"mem_{uuid.uuid4().hex}", user_id, kind, content, digest, session_id, confidence, now, now, now),
            )
        con.commit()


def list_memories(user_id: str, limit: int = 200) -> list[dict[str, Any]]:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        rows = con.execute(
            """SELECT id,kind,content,confidence,created_at,updated_at FROM deepcanvas_memory_items
               WHERE user_id=? AND active=1 ORDER BY updated_at DESC LIMIT ?""",
            (user_id, max(1, min(limit, 500))),
        ).fetchall()
    return [dict(row) for row in rows]


def save_manual(user_id: str, kind: str, content: str, confidence: int = 100) -> dict[str, Any]:
    """Create or refresh a user-authored durable memory."""
    ensure_schema()
    clean_content = _safe_memory(content)
    clean_kind = str(kind or "project").strip().lower()
    if not clean_content:
        raise ValueError("Memory content is required and cannot contain sensitive credentials.")
    if clean_kind not in _KINDS:
        raise ValueError("Unsupported memory type.")
    clean_confidence = max(0, min(int(confidence), 100))
    digest = hashlib.sha256(f"{clean_kind}:{clean_content.lower()}".encode()).hexdigest()
    now = _now()
    memory_id = f"mem_{uuid.uuid4().hex}"
    with auth._connection() as con:  # noqa: SLF001
        con.execute(
            """INSERT INTO deepcanvas_memory_items
               (id,user_id,kind,content,content_hash,source_session_id,confidence,active,created_at,updated_at,last_used_at)
               VALUES(?,?,?,?,?,NULL,?,1,?,?,?)
               ON CONFLICT(user_id,content_hash) DO UPDATE SET
                 confidence=excluded.confidence,active=1,updated_at=excluded.updated_at""",
            (memory_id, user_id, clean_kind, clean_content, digest, clean_confidence, now, now, now),
        )
        row = con.execute(
            """SELECT id,kind,content,confidence,created_at,updated_at
               FROM deepcanvas_memory_items WHERE user_id=? AND content_hash=?""",
            (user_id, digest),
        ).fetchone()
        con.commit()
    return dict(row)


def forget(user_id: str, memory_id: str) -> bool:
    ensure_schema()
    with auth._connection() as con:  # noqa: SLF001
        result = con.execute("UPDATE deepcanvas_memory_items SET active=0,updated_at=? WHERE id=? AND user_id=?", (_now(), memory_id, user_id))
        con.commit()
    return result.rowcount == 1
