"""Read exactly the three allowlisted tabs. Sheet values never become request URLs."""

from __future__ import annotations

import importlib
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid5

import httpx

sys.path.append(str(Path(__file__).resolve().parents[2] / "scripts"))
social = importlib.import_module("prepare-social-posts")

TABS = {"Files": "ebmb", "Member": "member", "Social content": "member"}
TYPES = {"PDF": "pdf", "GDOC": "docx", "DOCX": "docx", "CSV": "csv", "XLSX": "xlsx"}
NATIVE = {
    "application/vnd.google-apps.document": (
        "docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    "application/vnd.google-apps.spreadsheet": (
        "xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
}
MIME_KINDS = {
    "application/pdf": "pdf",
    "text/csv": "csv",
    **{mime: kind for kind, mime in NATIVE.values()},
    **{mime: kind for mime, (kind, _) in NATIVE.items()},
}
ID = re.compile(r"[A-Za-z0-9_-]{10,200}")
DRIVE = "https://www.googleapis.com/drive/v3/files/"


@dataclass(frozen=True)
class Source:
    tab: str
    line: int
    file_id: str
    name: str
    kind: str
    level: str

    @property
    def document_id(self) -> str:
        return str(uuid5(NAMESPACE_URL, DRIVE + self.file_id))


def parse_tabs(tabs: list[dict[str, Any]]) -> tuple[list[Source], int]:
    files: dict[str, Source] = {}
    unsupported = 0
    for tab, result in zip(TABS, tabs, strict=True):
        if result["range"].split("!")[0].strip("'") != tab:
            raise ValueError("unexpected sheet")
        header, *rows = result["values"]
        if not {"Link", "Level", "Name", "Type"}.issubset(header) or len(set(header)) != len(
            header
        ):
            raise ValueError("bad columns")
        for line, values in enumerate(rows, 2):
            row = dict(zip(header, [v.strip() for v in values], strict=False))
            if not any(v for k, v in row.items() if k != "Note"):
                continue
            level = row["Level"].lower()
            if level != TABS[tab]:
                raise ValueError("missing or conflicting level")
            kind = TYPES.get(row["Type"].upper())
            if not row["Type"]:
                raise ValueError("missing type")
            if kind is None:
                unsupported += 1
                continue
            url = urlsplit(row["Link"])
            match = re.fullmatch(r"/(?:file|document|spreadsheets)/d/([^/]+)(?:/.*)?", url.path)
            if (
                url.scheme != "https"
                or url.netloc not in {"drive.google.com", "docs.google.com"}
                or not match
                or not ID.fullmatch(match[1])
            ):
                raise ValueError("invalid file link")
            name = row["Name"]
            if not name or "/" in name or "\\" in name or "\x00" in name:
                raise ValueError("invalid name")
            if not name.lower().endswith("." + kind):
                name += "." + kind
            if tab == "Social content" and not social.YEARLY.fullmatch(name):
                raise ValueError("expected yearly document")
            if match[1] in files:
                raise ValueError("repeated Drive ID")
            files[match[1]] = Source(tab, line, match[1], name, kind, level)
    if not files:
        raise ValueError("empty file list")
    return list(files.values()), unsupported


def credentials() -> Any:
    # Lazy import so the worker and synthetic CI tests need no Google packages.
    account = importlib.import_module("google.oauth2.service_account")
    return account.Credentials.from_service_account_info(
        json.loads(os.environ["DRIVE_READER_JSON"]),
        scopes=[
            "https://www.googleapis.com/auth/drive.readonly",
            "https://www.googleapis.com/auth/spreadsheets.readonly",
        ],
    )


class Drive:
    def __init__(self, client: httpx.Client, reader: Any):
        self.client = client
        self.reader = reader

    def get(self, url: str, params: Any) -> httpx.Response:
        if not self.reader.valid:
            request = importlib.import_module("google.auth.transport.requests").Request
            self.reader.refresh(request())
        for attempt in range(3):
            try:
                response = self.client.get(
                    url, params=params, headers={"Authorization": "Bearer " + self.reader.token}
                )
            except httpx.TransportError:
                if attempt == 2:
                    raise
            else:
                if attempt == 2 or (response.status_code != 429 and response.status_code < 500):
                    return response.raise_for_status()
            time.sleep(2**attempt)
        raise AssertionError("unreachable")

    def sources(self, sheet: str) -> tuple[list[Source], int]:
        if not ID.fullmatch(sheet):
            raise ValueError("bad sheet ID")
        url = f"https://sheets.googleapis.com/v4/spreadsheets/{sheet}/values:batchGet"
        result = self.get(url, [("ranges", f"'{tab}'!A:J") for tab in TABS])
        return parse_tabs(result.json()["valueRanges"])

    def metadata(self, s: Source) -> dict[str, Any]:
        meta: dict[str, Any] = self.get(
            DRIVE + s.file_id,
            {"supportsAllDrives": "true", "fields": "version,mimeType,sha256Checksum,trashed"},
        ).json()
        if meta.get("trashed") or not meta.get("version"):
            raise ValueError("unavailable revision")
        if MIME_KINDS.get(meta["mimeType"]) != s.kind:
            raise ValueError("Drive type differs from sheet")
        return meta

    def download(self, s: Source, meta: dict[str, Any], root: Path) -> Path:
        url = DRIVE + s.file_id
        mime = meta["mimeType"]
        if mime in NATIVE:
            _, export = NATIVE[mime]
            data = self.get(url + "/export", {"mimeType": export}).content
        else:
            data = self.get(url, {"alt": "media", "supportsAllDrives": "true"}).content
        if self.metadata(s)["version"] != meta["version"]:
            raise ValueError("source changed during download")
        if s.tab == "Social content":
            platform: str = social.YEARLY.fullmatch(s.name)[1]
            src = root / platform / s.name
            src.parent.mkdir()
            src.write_bytes(data)
            social.prepare(src, root)
            return root / "Social media posts" / platform / s.name
        path = root / s.name
        path.write_bytes(data)
        return path
