"""Non-destructive production smoke check for the calendar assistant schema."""

from jiuwenclaw import auth
from jiuwenclaw import google_calendar


def main() -> None:
    with auth._connection() as connection:
        google_calendar._schema(connection)
        audit_total = int(connection.execute("SELECT COUNT(*) AS total FROM google_calendar_audit").fetchone()["total"])
        confirmation_total = int(connection.execute(
            "SELECT COUNT(*) AS total FROM google_calendar_change_confirmations"
        ).fetchone()["total"])
    print(f"calendar_schema_ok audit={audit_total} pending_confirmations={confirmation_total}")


if __name__ == "__main__":
    main()
