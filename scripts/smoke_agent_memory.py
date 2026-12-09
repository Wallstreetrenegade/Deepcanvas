"""Initialize and verify the production Chappie memory schema."""

import sys

sys.path.insert(0, "/app")

from jiuwenclaw import agent_memory, auth  # noqa: E402


def main() -> None:
    agent_memory.ensure_schema()
    con = auth._connect()  # noqa: SLF001
    try:
        memories = con.execute("SELECT COUNT(*) AS count FROM deepcanvas_memory_items").fetchone()
        summaries = con.execute("SELECT COUNT(*) AS count FROM deepcanvas_session_memory").fetchone()
        print(f"agent-memory: ok (memories={int(memories['count'])}, summaries={int(summaries['count'])})")
    finally:
        con.close()


if __name__ == "__main__":
    main()
