"""Initialize and verify controlled Gmail action tables in production."""

import sys

sys.path.insert(0, "/app")

from jiuwenclaw import auth, database, google_calendar  # noqa: E402


def main() -> None:
    con = auth._connect()  # noqa: SLF001
    try:
        google_calendar._schema(con)  # noqa: SLF001
        capabilities = con.execute("SELECT COUNT(*) AS count FROM google_workspace_capabilities").fetchone()
        confirmations = con.execute("SELECT COUNT(*) AS count FROM google_email_send_confirmations").fetchone()
        if database.is_postgres():
            columns = con.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_name='google_calendar_connections'"
            ).fetchall()
            names = {row["column_name"] for row in columns}
        else:
            names = {row["name"] for row in con.execute("PRAGMA table_info(google_calendar_connections)").fetchall()}
        assert "id" in names and "user_id" in names
        connections = con.execute("SELECT COUNT(*) AS count FROM google_calendar_connections").fetchone()
        print(f"google-email: ok (connections={int(connections['count'])}, capabilities={int(capabilities['count'])}, pending={int(confirmations['count'])})")
    finally:
        con.close()


if __name__ == "__main__":
    main()
