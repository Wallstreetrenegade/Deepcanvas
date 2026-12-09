"""Isolated, tenant-scoped browser sessions for Chappie.

This is intentionally independent of the legacy Jiuwen browser agent. All
Playwright objects live on one worker thread, every network request is checked
for private-address access, and consequential clicks require a second-turn
confirmation token.
"""

from __future__ import annotations

import ipaddress
import queue
import re
import secrets
import socket
import threading
import time
from concurrent.futures import Future
from dataclasses import dataclass, field
from typing import Any, Callable
from urllib.parse import urlparse

from jiuwenclaw import auth

_MAX_SESSIONS = 12
_SESSION_TTL = 20 * 60
_DANGEROUS = re.compile(r"\b(submit|send|post|publish|purchase|buy|pay|order|book|reserve|delete|remove|sign[ -]?in|log[ -]?in|confirm|authorize|transfer)\b", re.I)


def _validate_public_url(url: str) -> str:
    value = str(url or "").strip()
    if not value.startswith(("http://", "https://")):
        value = "https://" + value
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Only public HTTP and HTTPS URLs are allowed")
    host = parsed.hostname.lower().rstrip(".")
    if host == "localhost" or host.endswith(".localhost"):
        raise ValueError("Private or local network addresses are blocked")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)}
    except socket.gaierror as exc:
        raise ValueError("The website address could not be resolved") from exc
    if not addresses:
        raise ValueError("The website address could not be resolved")
    for raw in addresses:
        ip = ipaddress.ip_address(raw)
        if not ip.is_global:
            raise ValueError("Private, local, reserved, and link-local addresses are blocked")
    return value


@dataclass
class _Session:
    context: Any
    page: Any
    refs: dict[str, Any] = field(default_factory=dict)
    pending: dict[str, tuple[str, float]] = field(default_factory=dict)
    touched: float = field(default_factory=time.time)


class _BrowserWorker:
    def __init__(self) -> None:
        self._requests: queue.Queue[tuple[Future, Callable[[], Any]]] = queue.Queue()
        self._ready: Future = Future()
        threading.Thread(target=self._run, name="deepcanvas-browser", daemon=True).start()

    def _run(self) -> None:
        try:
            from playwright.sync_api import sync_playwright

            runtime = sync_playwright().start()
            browser = runtime.chromium.launch(headless=True, args=["--disable-dev-shm-usage", "--no-sandbox"])
            self._browser = browser
            self._sessions: dict[str, _Session] = {}
            self._ready.set_result(True)
        except Exception as exc:  # noqa: BLE001
            self._ready.set_exception(RuntimeError(f"Controlled browser is unavailable: {exc}"))
            return
        while True:
            future, action = self._requests.get()
            try:
                self._cleanup()
                future.set_result(action())
            except Exception as exc:  # noqa: BLE001
                future.set_exception(exc)

    def call(self, action: Callable[[], Any]) -> Any:
        self._ready.result(timeout=90)
        future: Future = Future()
        self._requests.put((future, action))
        return future.result(timeout=75)

    def _cleanup(self) -> None:
        cutoff = time.time() - _SESSION_TTL
        for user_id, session in list(self._sessions.items()):
            if session.touched < cutoff:
                session.context.close()
                self._sessions.pop(user_id, None)

    def session(self, user_id: str) -> _Session:
        existing = self._sessions.get(user_id)
        if existing:
            existing.touched = time.time()
            return existing
        if len(self._sessions) >= _MAX_SESSIONS:
            oldest = min(self._sessions, key=lambda key: self._sessions[key].touched)
            self._sessions.pop(oldest).context.close()
        context = self._browser.new_context(accept_downloads=False, viewport={"width": 1365, "height": 768})
        context.set_default_timeout(12_000)
        context.set_default_navigation_timeout(25_000)
        context.route("**/*", lambda route: route.continue_() if _route_allowed(route.request.url) else route.abort("blockedbyclient"))
        session = _Session(context=context, page=context.new_page())
        self._sessions[user_id] = session
        return session


def _route_allowed(url: str) -> bool:
    if url.startswith(("data:", "blob:", "about:")):
        return True
    try:
        _validate_public_url(url)
        return True
    except ValueError:
        return False


_WORKER: _BrowserWorker | None = None
_LOCK = threading.Lock()


def _worker() -> _BrowserWorker:
    global _WORKER
    with _LOCK:
        if _WORKER is None:
            _WORKER = _BrowserWorker()
        return _WORKER


def _user_id() -> str:
    return str(auth.require_current_user()["id"])


def _snapshot(session: _Session) -> dict[str, Any]:
    page = session.page
    session.refs.clear()
    elements = []
    locator = page.locator("a, button, input, textarea, select, [role=button]")
    count = min(locator.count(), 120)
    for index in range(count):
        item = locator.nth(index)
        try:
            if not item.is_visible():
                continue
            ref = f"e{len(elements) + 1}"
            tag = item.evaluate("el => el.tagName.toLowerCase()")
            text = (item.inner_text() if tag not in {"input", "textarea", "select"} else item.get_attribute("aria-label") or item.get_attribute("placeholder") or item.get_attribute("name") or "").strip()[:180]
            role = item.get_attribute("role") or tag
            type_value = item.get_attribute("type") or ""
            session.refs[ref] = item
            elements.append({"ref": ref, "role": role, "type": type_value, "text": text})
        except Exception:  # detached or cross-origin frame
            continue
    body = page.locator("body").inner_text(timeout=10_000)[:16_000]
    return {"title": page.title(), "url": page.url, "text": body, "elements": elements}


def open_page(url: str) -> dict[str, Any]:
    safe_url = _validate_public_url(url)
    user_id = _user_id()
    def action():
        session = _worker().session(user_id)
        session.page.goto(safe_url, wait_until="domcontentloaded")
        return _snapshot(session)
    return _worker().call(action)


def read_page() -> dict[str, Any]:
    user_id = _user_id()
    return _worker().call(lambda: _snapshot(_worker().session(user_id)))


def type_text(ref: str, text: str) -> dict[str, Any]:
    user_id = _user_id()
    def action():
        session = _worker().session(user_id)
        locator = session.refs.get(ref)
        if locator is None:
            raise ValueError("Element reference expired; read the page again")
        locator.fill(str(text)[:10_000])
        return _snapshot(session)
    return _worker().call(action)


def click(ref: str) -> dict[str, Any]:
    user_id = _user_id()
    def action():
        session = _worker().session(user_id)
        locator = session.refs.get(ref)
        if locator is None:
            raise ValueError("Element reference expired; read the page again")
        try:
            visible_text = locator.inner_text().strip()[:200]
        except Exception:
            visible_text = ""
        label = " ".join(filter(None, [visible_text, locator.get_attribute("aria-label"), locator.get_attribute("type")]))
        if _DANGEROUS.search(label):
            token = secrets.token_urlsafe(18)
            session.pending[token] = (ref, time.time() + 600)
            return {"confirmationRequired": True, "confirmationToken": token, "action": f"Click {label or ref}", "message": "Ask the user to explicitly confirm this action. Do not confirm it yourself."}
        locator.click()
        session.page.wait_for_timeout(400)
        return _snapshot(session)
    return _worker().call(action)


def confirm(token: str) -> dict[str, Any]:
    user_id = _user_id()
    def action():
        session = _worker().session(user_id)
        pending = session.pending.pop(str(token), None)
        if not pending or pending[1] < time.time():
            raise ValueError("Browser confirmation expired; request the action again")
        locator = session.refs.get(pending[0])
        if locator is None:
            raise ValueError("The page changed; request the action again")
        locator.click()
        session.page.wait_for_timeout(500)
        return _snapshot(session)
    return _worker().call(action)


def close_session() -> dict[str, Any]:
    user_id = _user_id()
    def action():
        session = _worker()._sessions.pop(user_id, None)
        if session:
            session.context.close()
        return {"closed": True}
    return _worker().call(action)
