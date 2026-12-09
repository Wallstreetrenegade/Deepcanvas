"""Initialize and verify the Chappie governance schema."""

import sys

sys.path.insert(0, "/app")

from jiuwenclaw import agent_governance, auth  # noqa: E402


def main() -> None:
    con = auth._connect()  # noqa: SLF001
    try:
        agent_governance._ensure_schema(con)  # noqa: SLF001
        row = con.execute("SELECT COUNT(*) AS count FROM agent_tool_audit").fetchone()
        print(f"agent-tool-audit: ok ({int(row['count'])} records)")
    finally:
        con.close()


if __name__ == "__main__":
    main()
