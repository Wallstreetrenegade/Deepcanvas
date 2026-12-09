"""Provision one isolated support/member account into an existing company."""

from __future__ import annotations

import json
import os
import secrets
import string
import sys

from jiuwenclaw import auth, team_up


def _password() -> str:
    alphabet = string.ascii_letters + string.digits + "!@#$%_-+"
    while True:
        value = "".join(secrets.choice(alphabet) for _ in range(24))
        if all(any(char in group for char in value) for group in (string.ascii_lowercase, string.ascii_uppercase, string.digits, "!@#$%_-+")):
            return value


def main() -> int:
    if len(sys.argv) != 4:
        raise SystemExit("Usage: add_company_member.py TEAM_ID NAME EMAIL")
    team_id, name, email = sys.argv[1], sys.argv[2].strip(), sys.argv[3].strip().lower()
    with auth._connection() as con:  # noqa: SLF001 - administrator provisioning boundary
        team = con.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
        if not team:
            raise SystemExit("Company not found.")
        if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise SystemExit("An account already exists for that email.")
        owner_row = con.execute("SELECT * FROM users WHERE id = ?", (team["owner_user_id"],)).fetchone()
    owner = auth._user_payload(owner_row)  # noqa: SLF001

    os.environ["DEEPCANVAS_ALLOW_SIGNUPS"] = "true"
    password = _password()
    member = auth.signup(email, password, name)["user"]
    owner_context = auth.set_current_user(owner)
    try:
        invite = team_up.invite_to_team(team_id, email)
    finally:
        auth.reset_current_user(owner_context)
    member_context = auth.set_current_user(member)
    try:
        team_up.respond_to_invite(invite["inviteId"], True)
        state = team_up.get_state()
    finally:
        auth.reset_current_user(member_context)
    joined = next((item for item in state["teams"] if item["id"] == team_id), None)
    if not joined:
        raise RuntimeError("Membership verification failed.")
    print(json.dumps({"name": name, "email": email, "password": password, "team": joined["name"]}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
