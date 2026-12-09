"""Initialize and verify controlled Gmail action tables in production."""

import sys

sys.path.insert(0, "/app")

from jiuwenclaw import auth, google_calendar  # noqa: E402


def main() -> None:
    con = auth._connect()  # noqa: SLF001
    try:
        google_calendar._schema(con)  # noqa: SLF001
        capabilities = con.execute("SELECT COUNT(*) AS count FROM google_workspace_capabilities").fetchone()
        confirmations = con.execute("SELECT COUNT(*) AS count FROM google_email_send_confirmations").fetchone()
        print(f"google-email: ok (capabilities={int(capabilities['count'])}, pending={int(confirmations['count'])})")
    finally:
        con.close()


if __name__ == "__main__":
    main()
