from __future__ import annotations

from .db import connection


def ensure_schema() -> None:
    """Create additive slim-backend tables without changing legacy data."""
    with connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS agent_model_credentials (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                api_base TEXT NOT NULL,
                encrypted_api_key TEXT NOT NULL,
                key_hint TEXT NOT NULL,
                key_version INTEGER NOT NULL DEFAULT 1,
                enabled BOOLEAN NOT NULL DEFAULT TRUE,
                created_at BIGINT NOT NULL,
                updated_at BIGINT NOT NULL,
                last_tested_at BIGINT,
                last_test_ok BOOLEAN
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS security_audit_log (
                id BIGSERIAL PRIMARY KEY,
                actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
                event_type TEXT NOT NULL,
                target_type TEXT NOT NULL,
                target_id TEXT,
                metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
                created_at BIGINT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS security_audit_actor_time_idx ON security_audit_log(actor_user_id, created_at DESC)"
        )
