"""Tenant-scoped document generation and short-lived downloads for Chappie."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import textwrap
import time
from pathlib import Path
from typing import Any

from jiuwenclaw import auth
from jiuwenclaw.utils import get_user_workspace_dir


def _secret() -> bytes:
    value = os.getenv("DEEPCANVAS_DOCUMENT_SIGNING_KEY") or os.getenv("AUTH_ENCRYPTION_KEY")
    if value:
        return value.encode("utf-8")
    # Reuse the app's stable, permission-restricted credential key when a
    # dedicated signing key was not supplied. Calling the helper also creates
    # it safely on a new installation.
    auth._runtime_secret_cipher()  # noqa: SLF001
    key_path = auth._db_path().parent / "runtime_config.key"  # noqa: SLF001
    return key_path.read_bytes().strip()


def _safe_file_name(value: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", value.strip()).strip("-.") or "chappie-document"
    if not stem.lower().endswith(".pdf"):
        stem += ".pdf"
    return stem[:120]


def _pdf_bytes(title: str, content: str) -> bytes:
    """Create a small standards-compliant text PDF without native dependencies."""
    lines: list[str] = []
    for paragraph in (f"{title}\n\n{content}").splitlines():
        lines.extend(textwrap.wrap(paragraph, width=88, replace_whitespace=False) or [""])
    pages = [lines[index:index + 46] for index in range(0, max(1, len(lines)), 46)] or [[]]
    objects: list[bytes] = []

    def add(value: bytes) -> int:
        objects.append(value)
        return len(objects)

    catalog = add(b"")
    pages_root = add(b"")
    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    page_ids: list[int] = []
    for page_lines in pages:
        commands = ["BT", "/F1 11 Tf", "54 748 Td", "14 TL"]
        for index, line in enumerate(page_lines):
            escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            commands.append(f"({escaped}) Tj" if index == 0 else f"T* ({escaped}) Tj")
        commands.append("ET")
        stream = "\n".join(commands).encode("latin-1", "replace")
        content_id = add(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
        page_id = add(f"<< /Type /Page /Parent {pages_root} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {font} 0 R >> >> /Contents {content_id} 0 R >>".encode())
        page_ids.append(page_id)
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {pages_root} 0 R >>".encode()
    kids = " ".join(f"{item} 0 R" for item in page_ids)
    objects[pages_root - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(output)
    output.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(output)


def create_pdf(title: str, content: str, file_name: str = "") -> dict[str, Any]:
    user = auth.require_current_user()
    if not title.strip() or not content.strip():
        raise ValueError("A title and document content are required")
    directory = auth.get_current_user_data_dir() / "generated_documents"
    directory.mkdir(parents=True, exist_ok=True)
    document_id = secrets.token_urlsafe(18)
    name = _safe_file_name(file_name or title)
    path = directory / f"{document_id}.pdf"
    path.write_bytes(_pdf_bytes(title.strip()[:200], content.strip()[:100_000]))
    payload = {"u": str(user["id"]), "d": document_id, "n": name, "e": int(time.time()) + 3600}
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=")
    signature = hmac.new(_secret(), raw, hashlib.sha256).digest()
    token = raw.decode() + "." + base64.urlsafe_b64encode(signature).rstrip(b"=").decode()
    return {"fileName": name, "downloadUrl": f"/api/v1/agent/documents/download?token={token}", "expiresIn": 3600}


def resolve_download(token: str) -> tuple[Path, str]:
    try:
        raw_text, signature_text = token.split(".", 1)
        raw = raw_text.encode()
        supplied = base64.urlsafe_b64decode(signature_text + "=" * (-len(signature_text) % 4))
        if not hmac.compare_digest(supplied, hmac.new(_secret(), raw, hashlib.sha256).digest()):
            raise ValueError
        payload = json.loads(base64.urlsafe_b64decode(raw_text + "=" * (-len(raw_text) % 4)))
        if int(payload["e"]) < int(time.time()):
            raise ValueError
        user_id = re.sub(r"[^A-Za-z0-9_.-]", "_", str(payload["u"]))
        document_id = re.sub(r"[^A-Za-z0-9_-]", "", str(payload["d"]))
        path = get_user_workspace_dir() / "users" / user_id / "generated_documents" / f"{document_id}.pdf"
        if not path.is_file():
            raise ValueError
        return path, _safe_file_name(str(payload["n"]))
    except Exception as exc:
        raise ValueError("This document link is invalid or has expired") from exc
