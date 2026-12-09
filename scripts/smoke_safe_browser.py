"""Production smoke test for Deep Canvas' isolated controlled browser."""

import sys

sys.path.insert(0, "/app")

from jiuwenclaw import auth, safe_browser


def main() -> None:
    token = auth.set_current_user({"id": "controlled-browser-smoke"})
    try:
        opened = safe_browser.open_page("https://example.com")
        print(f"open-result: {opened}")
        assert "Example Domain" in str(opened.get("title"))
        print("public-page: ok")

        try:
            safe_browser.open_page("http://127.0.0.1")
        except ValueError as exc:
            assert "blocked" in str(exc).lower()
            print("private-network-block: ok")
        else:
            raise AssertionError("private-network URL was not blocked")
    finally:
        safe_browser.close_session()
        auth.reset_current_user(token)


if __name__ == "__main__":
    main()
