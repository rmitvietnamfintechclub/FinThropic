"""Load the listed Drive files into Supabase Storage with their level (PBI-024.3, #387).

Reads the file-list tabs exported as CSV (`Files`, `Member`, `Social content`), finds each row's
file in the downloaded Drive folders by `Folder path` and `Name`, and for each supported file
(PDF, DOCX, XLSX, CSV; a Google Doc exported as DOCX counts as DOCX):

1. inserts a `documents` row with `access_level` from the `Level` column and status `uploading`;
2. uploads the file to the `documents` bucket at `<documentId>/<file name>`.

The level always comes from the `Level` column: a row with any other value stops a real run. The
`Unreadable` and `Require access` tabs are never loaded. Rows of other types (links, pictures,
videos) are listed as not loaded, with the reason.

Both Supabase projects are on the free plan, so the script stores as little as it can. Identical
files at the same level are loaded once. A PDF over --compress-pdf-over MB is rewritten with
Ghostscript, and the smaller copy is used only when every page keeps the same text. A file still
over 20 MB (the app's upload limit) is not loaded.

The file stays in `uploading`: the worker trigger (#129) does not exist yet, so no status makes the
worker pick a file up. `documents.content_hash` is left to the worker, which uses it to skip
re-indexing (#81). A re-run skips a file already loaded with the same folder, name and SHA-256,
using a local manifest per Supabase project. --undo deletes what a manifest lists.

Run from the repository root, with the packages of ingest/requirements.txt installed:

    python scripts/load-drive-files.py --drive <folder> --dry-run <tab.csv>...
    SUPABASE_URL=... SUPABASE_SECRET_KEY=... \
        python scripts/load-drive-files.py --drive <folder> --owner <profile uuid> <tab.csv>...
    SUPABASE_URL=... SUPABASE_SECRET_KEY=... python scripts/load-drive-files.py --undo <manifest>

The dry run needs no credentials and makes no network call. Results (not loaded rows with their
reason) and the manifest are written under fixtures/private/load-drive-files/, which git ignores.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import uuid
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "ingest"))

try:
    from steps.store import sha256_file  # the worker's own hash, so both agree on a file
except ImportError as exc:
    sys.exit(f"Cannot load the ingest package ({exc}). Install ingest/requirements.txt first.")

BUCKET = "documents"
MB = 1024 * 1024
MAX_FILE_BYTES = 20 * MB  # MAX_FILE_BYTES in web/src/contracts/documents.dto.ts
DEFAULT_OUT_DIR = REPO_ROOT / "fixtures" / "private" / "load-drive-files"
REQUIRED_COLUMNS = ("Folder path", "Name", "Type", "Level")
NEVER_LOADED_TABS = {"unreadable", "require access"}
LEVELS = {"ebmb": "ebmb", "member": "member"}  # Level column -> documents.access_level
# Sheet Type -> documents.file_type. Drive exports a Google Doc (GDOC) as DOCX.
SUPPORTED_TYPES = {"PDF": "pdf", "DOCX": "docx", "XLSX": "xlsx", "CSV": "csv", "GDOC": "docx"}
CONTENT_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "text/csv",
}
GHOSTSCRIPT_ARGS = [
    "-q",
    "-dNOPAUSE",
    "-dBATCH",
    "-dSAFER",
    "-sDEVICE=pdfwrite",
    "-dPDFSETTINGS=/ebook",
    "-dCompatibilityLevel=1.6",
]
UNDO_BATCH = 100  # objects or rows per delete request
UPLOAD_ATTEMPTS = 3  # a dropped connection or a 5xx is tried again, waiting 5 s, then 10 s
UPLOAD_RETRY_SECONDS = 5.0
# Supabase Storage refuses object keys outside this set (accents, brackets), so the key uses an
# ASCII copy of the name; documents.name keeps the real one.
_UNSAFE_KEY_CHARS = re.compile(r"[^\w!\-.*'() &$@=;:+,?]", re.ASCII)
_YEAR = re.compile(r"(\d{4})(?:\.0)?")
_PYMUPDF_LOCK = threading.Lock()

Transport = Callable[[str, str, dict[str, str], bytes | None], tuple[int, Any]]


class LoadError(Exception):
    """The run cannot start or continue; nothing more is written."""


@dataclass(frozen=True)
class Row:
    tab: str
    line: int
    folder: str
    name: str
    type: str
    level: str
    year: str


@dataclass(frozen=True)
class Planned:
    row: Row
    access_level: str
    file_type: str
    path: Path
    upload_name: str


@dataclass(frozen=True)
class Candidate:
    """A matched file with its content hash and size on disk."""

    planned: Planned
    sha256: str
    size: int


@dataclass(frozen=True)
class Outcome:
    row: Row
    outcome: (
        str  # loaded, would load, skipped, duplicate, not supported, not found, problem, failed
    )
    reason: str = ""
    document_id: str = ""
    size: int = 0  # bytes stored (loaded, would load), else the original size when known
    saved: int = 0  # bytes compression saved on a stored file


@dataclass
class Plan:
    loadable: list[Planned] = field(default_factory=list)
    not_loaded: list[Outcome] = field(default_factory=list)
    renamed_on_disk: int = 0


@dataclass
class Metrics:
    """Counted from every thread, reported at the end and written by --json."""

    started: float = field(default_factory=time.perf_counter)
    http_requests: int = 0
    upload_seconds: list[float] = field(default_factory=list)
    upload_bytes: int = 0
    upload_window: list[float] = field(default_factory=list)  # first start, last end
    compression: list[dict[str, Any]] = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def count_request(self) -> None:
        with self.lock:
            self.http_requests += 1

    def record_upload(self, started: float, ended: float, size: int) -> None:
        with self.lock:
            self.upload_seconds.append(ended - started)
            self.upload_bytes += size
            first = min([started, *self.upload_window[:1]])
            last = max([ended, *self.upload_window[1:]])
            self.upload_window = [first, last]

    def record_compression(self, entry: dict[str, Any]) -> None:
        with self.lock:
            self.compression.append(entry)


def _norm(text: str) -> str:
    """macOS stores names decomposed, the sheet composed: compare both composed and trimmed."""
    return unicodedata.normalize("NFC", text).strip()


def read_tab(path: Path) -> list[Row]:
    tab = path.stem
    # Google Sheets names a downloaded tab "<sheet title> - <tab>.csv".
    if tab.rsplit(" - ", 1)[-1].casefold() in NEVER_LOADED_TABS:
        raise LoadError(f"{path.name}: the {tab} tab is never loaded")
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = [name for name in REQUIRED_COLUMNS if name not in (reader.fieldnames or [])]
        if missing:
            raise LoadError(f"{path.name}: missing column(s) {', '.join(missing)}")
        return [
            Row(
                tab=tab,
                line=line,
                folder=" / ".join(
                    _norm(part) for part in (record["Folder path"] or "").split(" / ")
                ),
                name=_norm(record["Name"] or ""),
                type=_norm(record["Type"] or "").upper(),
                level=_norm(record["Level"] or ""),
                year=_norm(record.get("Year") or ""),
            )
            for line, record in enumerate(reader, start=2)
            # The Social content tab ends with notes. Never skip a partial file row.
            if any(str(value or "").strip() for key, value in record.items() if key != "Note")
        ]


def index_tree(
    root: Path,
) -> tuple[dict[str, list[tuple[str, ...]]], dict[tuple[str, ...], Path]]:
    """File name -> the relative paths (as composed parts) of every file with that name, and
    each composed path -> the path on disk, which Linux keeps in its own normal form."""
    index: dict[str, list[tuple[str, ...]]] = {}
    on_disk: dict[tuple[str, ...], Path] = {}
    for path in root.rglob("*"):
        if path.is_file() and not path.name.startswith("."):
            parts = (
                _norm(root.absolute().name),
                *(_norm(part) for part in path.relative_to(root).parts),
            )
            index.setdefault(parts[-1], []).append(parts)
            on_disk[parts] = path
    return index, on_disk


def access_level(raw: str) -> str | None:
    return LEVELS.get(raw.casefold())


def find_file(
    row: Row, file_type: str, index: Mapping[str, list[tuple[str, ...]]]
) -> list[tuple[str, ...]]:
    """Files whose folders end with the row's folder path; the year breaks a tie."""
    folder = tuple(part for part in row.folder.split(" / ") if part)
    # Drive's download adds the export suffix to a Google Doc: "Notes" -> "Notes.docx".
    names = [row.name, f"{row.name}.{file_type}"]
    found = [
        parts
        for name in names
        for parts in index.get(name, [])
        if len(parts) > len(folder) and parts[-1 - len(folder) : -1] == folder
    ]
    year = _YEAR.fullmatch(row.year)
    if year:  # never another year's file, even when the row's own year was not downloaded
        found = [
            parts
            for parts in found
            if all(not _YEAR.fullmatch(part) or part == year.group(1) for part in parts[:-1])
        ]
    if len(found) > 1 and year:
        found = [parts for parts in found if year.group(1) in parts[:-1]]
    return found


def plan(rows: Sequence[Row], root: Path) -> Plan:
    index, on_disk = index_tree(root)
    result = Plan()
    claimed: set[tuple[str, ...]] = set()
    for row in rows:
        level = access_level(row.level)
        if level is None:
            reason = f"level {row.level!r} is not EBMB or Member" if row.level else "no level"
            result.not_loaded.append(Outcome(row, "problem", reason))
            continue
        file_type = SUPPORTED_TYPES.get(row.type)
        if file_type is None:
            reason = f"type {row.type or 'blank'} not supported"
            result.not_loaded.append(Outcome(row, "not supported", reason))
            continue
        found = find_file(row, file_type, index)
        if not found:
            result.not_loaded.append(Outcome(row, "not found", "no file at this folder and name"))
            continue
        if len(found) > 1:
            reason = f"{len(found)} files match this folder and name"
            result.not_loaded.append(Outcome(row, "problem", reason))
            continue
        parts = found[0]
        if parts in claimed:
            result.not_loaded.append(Outcome(row, "problem", "another row uses the same file"))
            continue
        suffix = Path(parts[-1]).suffix.lower()
        if suffix != f".{file_type}":
            reason = f"sheet says {row.type}, the file is {suffix or 'without suffix'}"
            result.not_loaded.append(Outcome(row, "problem", reason))
            continue
        claimed.add(parts)
        if parts[-1] != row.name:
            result.renamed_on_disk += 1
        upload_name = row.name
        if not upload_name.lower().endswith(f".{file_type}"):
            upload_name = f"{upload_name}.{file_type}"
        result.loadable.append(Planned(row, level, file_type, on_disk[parts], upload_name))
    return result


def measure(planned: Planned) -> Candidate:
    return Candidate(planned, sha256_file(str(planned.path)) or "", planned.path.stat().st_size)


def dedupe(
    candidates: Sequence[Candidate],
) -> tuple[list[Candidate], list[tuple[Candidate, Candidate]]]:
    """Keep the first file of each content and level; the copies point to it.

    Same bytes at two levels load once per level: picking one level would guess it.
    """
    first: dict[tuple[str, str], Candidate] = {}
    unique: list[Candidate] = []
    copies: list[tuple[Candidate, Candidate]] = []
    for candidate in candidates:
        key = (candidate.sha256, candidate.planned.access_level)
        if key in first:
            copies.append((candidate, first[key]))
        else:
            first[key] = candidate
            unique.append(candidate)
    return unique, copies


def duplicate_outcome(copy: Candidate, original: Candidate, root: Path) -> Outcome:
    where = original.planned.path.relative_to(root)
    return Outcome(copy.planned.row, "duplicate", f"duplicate of {where}", size=copy.size)


def choose_sample(candidates: Sequence[Candidate], count: int) -> list[Candidate]:
    """`count` files for a benchmark: both levels, every type, the largest files, typical ones.

    First the largest file of each level and of each type, then half the remaining slots go to
    the largest files left and half are spread evenly over the rest by size. Keeps file order.
    """
    by_size = sorted(range(len(candidates)), key=lambda i: candidates[i].size, reverse=True)
    chosen: list[int] = []
    keys: tuple[Callable[[Candidate], str], ...] = (
        lambda c: c.planned.access_level,
        lambda c: c.planned.file_type,
    )
    for key in keys:
        covered = {key(candidates[i]) for i in chosen}
        for index in by_size:
            value = key(candidates[index])
            if value not in covered and len(chosen) < count:
                covered.add(value)
                chosen.append(index)
    rest = [index for index in by_size if index not in chosen]
    slots = max(0, count - len(chosen))
    largest, rest = rest[: slots // 2], rest[slots // 2 :]
    spread = slots - len(largest)
    if spread >= len(rest):
        chosen += largest + rest
    elif spread:
        step = len(rest) / spread
        chosen += largest + [rest[int(step * n + step / 2)] for n in range(spread)]
    return [candidates[index] for index in sorted(chosen)]


def storage_name(name: str) -> str:
    """A key Storage accepts: "Học phí [A].pdf" -> "Hoc phi _A_.pdf"."""
    folded = unicodedata.normalize("NFKD", name.replace("đ", "d").replace("Đ", "D"))
    plain = "".join(char for char in folded if not unicodedata.combining(char))
    return _UNSAFE_KEY_CHARS.sub("_", plain)


def page_texts(path: Path) -> list[str]:
    """Each page's text with each run of whitespace made one space: Ghostscript may change the
    spacing, but a copy that joins or splits words reads differently.

    Read with pymupdf, the worker's PDF reader, so the check sees what the index will see.
    """
    import pymupdf

    # pymupdf does not support threads, and uploads run in a thread pool.
    with _PYMUPDF_LOCK, pymupdf.open(path) as document:  # type: ignore[no-untyped-call]
        return [" ".join(page.get_text().split()) for page in document]


def compress_pdf(source: Path, target: Path, ghostscript: str) -> None:
    subprocess.run(
        [ghostscript, *GHOSTSCRIPT_ARGS, f"-sOutputFile={target}", str(source)],
        check=True,
        capture_output=True,
        timeout=900,
    )


def choose_version(
    candidate: Candidate,
    compress_over: int,
    ghostscript: str | None,
    temp_dir: Path,
    metrics: Metrics,
) -> tuple[Path, int]:
    """The file to upload and its size: a compressed copy if it is smaller and reads the same."""
    original = (candidate.planned.path, candidate.size)
    if candidate.planned.file_type != "pdf" or candidate.size <= compress_over:
        return original
    started = time.perf_counter()
    target = temp_dir / f"{uuid.uuid4()}.pdf"
    after: int | None = None
    if ghostscript is None:
        used, reason = "original", "Ghostscript (gs) not found"
    else:
        try:
            compress_pdf(candidate.planned.path, target, ghostscript)
            after = target.stat().st_size
            if after >= candidate.size:
                used, reason = "original", "the compressed copy is not smaller"
            elif page_texts(target) != page_texts(candidate.planned.path):
                used, reason = "original", "the compressed copy's text differs"
            else:
                used, reason = "compressed", "same text on every page"
        except (OSError, subprocess.SubprocessError, RuntimeError, ValueError) as exc:
            used, reason = "original", f"compression failed: {type(exc).__name__}"
    metrics.record_compression(
        {
            "name": candidate.planned.row.name,
            "before_bytes": candidate.size,
            "after_bytes": after,
            "used": used,
            "reason": reason,
            "seconds": round(time.perf_counter() - started, 1),
        }
    )
    after_text = f"{after / MB:.1f} MB" if after is not None else "-"
    print(
        f"PDF {candidate.size / MB:.1f} MB -> {after_text}, uploading the {used} "
        f"({reason}): {candidate.planned.row.name}",
        flush=True,
    )
    return (target, after) if used == "compressed" and after is not None else original


class Supabase:
    """The few PostgREST and Storage calls the loader needs, with the secret (service_role) key."""

    def __init__(
        self, url: str, key: str, transport: Transport | None = None, metrics: Metrics | None = None
    ) -> None:
        self._url = url.rstrip("/")
        self._key = key
        self._transport: Transport = transport or HttpxTransport()
        self._metrics = metrics or Metrics()
        self._sleep: Callable[[float], None] = time.sleep

    def check_bucket(self) -> None:
        status, body = self._call("GET", f"/storage/v1/bucket/{BUCKET}")
        if status != 200:
            raise LoadError(f"no Storage bucket {BUCKET!r} in {self._url} ({status}: {body})")

    def check_owner(self, owner: str) -> None:
        status, body = self._call("GET", f"/rest/v1/profiles?user_id=eq.{owner}&select=user_id")
        if status != 200 or not body:
            raise LoadError(f"--owner {owner} is not a profile in {self._url} ({status})")

    def insert_document(self, fields: dict[str, Any]) -> None:
        self._expect("POST", "/rest/v1/documents", fields, prefer="return=minimal")

    def upload(self, storage_path: str, content: bytes, file_type: str) -> None:
        """A large upload over a slow link can be reset midway (seen in the benchmark), so a dropped
        connection or a 5xx is tried again. Storage stores an object whole or not at all, so a
        "Duplicate" answer on a retry means the attempt that lost its reply did store it."""
        path = f"/storage/v1/object/{BUCKET}/{quote(storage_path)}"
        for attempt in range(1, UPLOAD_ATTEMPTS + 1):
            try:
                status, response = self._call(
                    "POST", path, content, content_type=CONTENT_TYPES[file_type]
                )
            except LoadError:
                if attempt == UPLOAD_ATTEMPTS:
                    raise
            else:
                if 200 <= status < 300 or (attempt > 1 and _is_duplicate(status, response)):
                    return
                if status < 500 or attempt == UPLOAD_ATTEMPTS:
                    raise LoadError(f"POST {path} failed with status {status}: {response}")
            self._sleep(UPLOAD_RETRY_SECONDS * attempt)

    def delete_objects(self, storage_paths: Sequence[str]) -> None:
        self._expect("DELETE", f"/storage/v1/object/{BUCKET}", {"prefixes": list(storage_paths)})

    def delete_documents(self, document_ids: Sequence[str]) -> None:
        ids = ",".join(document_ids)
        self._expect("DELETE", f"/rest/v1/documents?id=in.({ids})", prefer="return=minimal")

    def _expect(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | bytes | None = None,
        prefer: str | None = None,
        content_type: str = "application/json",
    ) -> None:
        status, response = self._call(method, path, body, prefer, content_type)
        if not 200 <= status < 300:
            raise LoadError(
                f"{method} {path.split('?')[0]} failed with status {status}: {response}"
            )

    def _call(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | bytes | None = None,
        prefer: str | None = None,
        content_type: str = "application/json",
    ) -> tuple[int, Any]:
        headers = {"apikey": self._key, "Authorization": f"Bearer {self._key}"}
        if body is not None:
            headers["Content-Type"] = content_type
        if prefer is not None:
            headers["Prefer"] = prefer
        if method == "POST" and path.startswith("/storage/"):
            headers["x-upsert"] = "false"  # never overwrite an object
        data = json.dumps(body).encode() if isinstance(body, dict) else body
        self._metrics.count_request()
        return self._transport(method, f"{self._url}{path}", headers, data)


def _is_duplicate(status: int, response: Any) -> bool:
    """Storage answers an existing object with 409, or 400 with statusCode "409"."""
    code = str(response.get("statusCode", "")) if isinstance(response, dict) else ""
    return status == 409 or code == "409"


class HttpxTransport:
    """One client shared by every thread, so connections are reused instead of reopened."""

    def __init__(self) -> None:
        import httpx

        self._httpx = httpx
        self._client = httpx.Client(timeout=300)

    def __call__(
        self, method: str, url: str, headers: dict[str, str], content: bytes | None
    ) -> tuple[int, Any]:
        try:
            response = self._client.request(method, url, headers=headers, content=content)
        except (self._httpx.HTTPError, self._httpx.InvalidURL) as exc:
            raise LoadError(f"cannot reach SUPABASE_URL: {exc}") from exc
        try:
            return response.status_code, response.json() if response.content else {}
        except ValueError:
            return response.status_code, {"error": response.text[:200]}


class Manifest:
    """What this machine loaded into one Supabase project: (year, folder, name) -> sha256, id.

    The year is part of the key: the sheet lists a 2025 and a 2026 file under the same folder path
    and name, and without it the second one overwrote the first's entry."""

    def __init__(self, path: Path, supabase_url: str | None) -> None:
        self.path = path
        self.supabase_url = supabase_url
        self.files: dict[tuple[str, str, str], dict[str, str]] = {}
        self._lock = threading.Lock()
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            stored_url = data.get("supabase_url") or ""
            if supabase_url and stored_url.rstrip("/") != supabase_url.rstrip("/"):
                raise LoadError(f"{path} belongs to {data.get('supabase_url')}, not {supabase_url}")
            for entry in data.get("files", []):
                self.files[_entry_key(entry)] = entry

    def add(self, planned: Planned, sha256: str, document_id: str, storage_path: str) -> None:
        with self._lock:
            self.files[_row_key(planned.row)] = {
                "year": planned.row.year,
                "folder": planned.row.folder,
                "name": planned.row.name,
                "sha256": sha256,
                "access_level": planned.access_level,
                "document_id": document_id,
                "storage_path": storage_path,
            }
            self._save()

    def remove(self, entries: Sequence[dict[str, str]]) -> None:
        with self._lock:
            for entry in entries:
                self.files.pop(_entry_key(entry), None)
            self._save()

    def _save(self) -> None:
        # Saved after every change, through a temporary file, so a crash loses at most one entry.
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        data = {"supabase_url": self.supabase_url, "files": list(self.files.values())}
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        temporary.replace(self.path)


def _row_key(row: Row) -> tuple[str, str, str]:
    return (row.year, row.folder, row.name)


def _entry_key(entry: Mapping[str, str]) -> tuple[str, str, str]:
    return (entry.get("year", ""), entry["folder"], entry["name"])


def already_loaded(candidate: Candidate, manifest: Manifest) -> Outcome | None:
    """Skipped when loaded before unchanged; a problem when its content or level changed since."""
    planned = candidate.planned
    entry = manifest.files.get(_row_key(planned.row))
    if entry is None:
        # A copy loaded under another row (the tabs came in another order, or that row left).
        same = (candidate.sha256, planned.access_level)
        stored = next(
            (e for e in manifest.files.values() if (e["sha256"], e["access_level"]) == same), None
        )
        if stored is None:
            return None
        reason = f"same content already loaded as {stored['folder']} / {stored['name']}"
        return Outcome(planned.row, "skipped", reason, stored["document_id"], candidate.size)
    if entry["access_level"] != planned.access_level:
        reason = f"loaded as {entry['access_level']}, now {planned.access_level}: fix it by hand"
        return Outcome(planned.row, "problem", reason, entry["document_id"])
    if entry["sha256"] != candidate.sha256:
        reason = "the file changed since it was loaded: replace it by hand"
        return Outcome(planned.row, "problem", reason, entry["document_id"])
    return Outcome(planned.row, "skipped", "already loaded", entry["document_id"], candidate.size)


@dataclass(frozen=True)
class Job:
    """What every file's load needs; shared by the worker threads."""

    client: Supabase | None  # None in a dry run
    owner: str
    manifest: Manifest | None
    compress_over: int
    ghostscript: str | None
    temp_dir: Path
    metrics: Metrics


def load(candidate: Candidate, job: Job) -> Outcome:
    planned = candidate.planned
    path, size = choose_version(
        candidate, job.compress_over, job.ghostscript, job.temp_dir, job.metrics
    )
    if size > MAX_FILE_BYTES:
        reason = f"over 20 MB: {size / MB:.1f} MB after compression"
        return Outcome(planned.row, "problem", reason, size=candidate.size)
    if job.client is None or job.manifest is None:
        return Outcome(planned.row, "would load", size=size, saved=candidate.size - size)
    document_id = str(uuid.uuid4())
    storage_path = f"{document_id}/{storage_name(planned.upload_name)}"
    try:
        job.client.insert_document(
            {
                "id": document_id,
                "name": planned.upload_name,
                "file_type": planned.file_type,
                "storage_path": storage_path,
                "access_level": planned.access_level,
                "owner": job.owner,
                "status": "uploading",
            }
        )
    except LoadError as exc:
        return Outcome(planned.row, "failed", str(exc))
    try:
        content = path.read_bytes()
        started = time.perf_counter()
        job.client.upload(storage_path, content, planned.file_type)
        job.metrics.record_upload(started, time.perf_counter(), size)
    except (LoadError, OSError) as exc:
        try:
            job.client.delete_documents([document_id])  # a row without its file never indexes
        except LoadError as delete_exc:
            reason = f"{exc}; row left behind: {delete_exc}"
            return Outcome(planned.row, "failed", reason, document_id)
        return Outcome(planned.row, "failed", str(exc))
    job.manifest.add(planned, candidate.sha256, document_id, storage_path)
    return Outcome(planned.row, "loaded", "", document_id, size, candidate.size - size)


def undo(manifest: Manifest, client: Supabase | None) -> int:
    """Delete the objects, then the rows, of every file the manifest lists; batch by batch."""
    entries = list(manifest.files.values())
    if client is None:
        print(f"Would delete {len(entries)} object(s) and documents row(s) of {manifest.path}")
        return 0
    for start in range(0, len(entries), UNDO_BATCH):
        batch = entries[start : start + UNDO_BATCH]
        client.delete_objects([entry["storage_path"] for entry in batch])
        client.delete_documents([entry["document_id"] for entry in batch])
        manifest.remove(batch)
        print(f"Deleted {start + len(batch)}/{len(entries)}", flush=True)
    return 0


def write_results(outcomes: Sequence[Outcome], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            ["Tab", "Line", "Folder path", "Name", "Type", "Level", "Outcome", "Reason"]
        )
        for item in outcomes:
            row = item.row
            writer.writerow(
                [
                    row.tab,
                    row.line,
                    row.folder,
                    row.name,
                    row.type,
                    row.level,
                    item.outcome,
                    item.reason,
                ]
            )


def _percentile(values: Sequence[float], share: float) -> float:
    """Nearest rank: the smallest value with at least `share` of the values at or below it."""
    ordered = sorted(values)
    return ordered[max(0, math.ceil(share * len(ordered)) - 1)] if ordered else 0.0


def metrics_report(outcomes: Sequence[Outcome], metrics: Metrics, dry_run: bool) -> dict[str, Any]:
    stored = [o for o in outcomes if o.outcome in ("loaded", "would load")]
    copies = [o for o in outcomes if o.outcome == "duplicate"]
    too_big = [o for o in outcomes if o.reason.startswith("over 20 MB")]
    saved_compression = sum(o.saved for o in stored)
    saved_dedupe = sum(o.size for o in copies)
    stored_bytes = sum(o.size for o in stored)
    window = metrics.upload_window
    upload_wall = window[1] - window[0] if len(window) == 2 else 0.0
    return {
        "dry_run": dry_run,
        "wall_seconds": round(time.perf_counter() - metrics.started, 1),
        "files_stored": len(stored),
        "bytes_stored": stored_bytes,
        "bytes_without_compression_and_dedupe": stored_bytes + saved_compression + saved_dedupe,
        "bytes_saved_by_compression": saved_compression,
        "bytes_saved_by_dedupe": saved_dedupe,
        "duplicate_copies": len(copies),
        "files_over_20_mb": len(too_big),
        "bytes_over_20_mb": sum(o.size for o in too_big),
        "files_uploaded": len(metrics.upload_seconds),
        "bytes_uploaded": metrics.upload_bytes,
        "upload_mb_per_second": round(metrics.upload_bytes / MB / upload_wall, 2)
        if upload_wall
        else 0.0,
        "upload_latency_seconds": {
            "p50": round(_percentile(metrics.upload_seconds, 0.5), 3),
            "p95": round(_percentile(metrics.upload_seconds, 0.95), 3),
            "max": round(max(metrics.upload_seconds, default=0.0), 3),
        },
        "http_requests": metrics.http_requests,
        "compression": metrics.compression,
    }


def _counts(counter: Counter[str]) -> str:
    """750 (docx 459, pdf 143, xlsx 148)"""
    parts = ", ".join(f"{key} {value}" for key, value in sorted(counter.items()))
    return f"{sum(counter.values())}" + (f" ({parts})" if parts else "")


def _mb(size: int) -> str:
    return f"{size / MB:.1f} MB"


def summary(found: Plan, outcomes: Sequence[Outcome], report: dict[str, Any]) -> str:
    dry_run = report["dry_run"]
    by_outcome = Counter(item.outcome for item in outcomes)
    stored = [o for o in outcomes if o.outcome in ("loaded", "would load")]
    stored_rows = {(o.row.tab, o.row.line) for o in stored}
    planned = [p for p in found.loadable if (p.row.tab, p.row.line) in stored_rows]
    unsupported = Counter(o.row.type for o in outcomes if o.outcome == "not supported")
    problems = Counter(o.reason.split(":")[0] for o in outcomes if o.outcome == "problem")
    latency = report["upload_latency_seconds"]
    lines = [
        f"Matched supported files: {len(found.loadable)}",
        f"  file on disk named differently from the sheet: {found.renamed_on_disk}",
        f"{'Would load' if dry_run else 'Loaded'}: "
        f"{_counts(Counter(p.access_level for p in planned))}",
        f"  by type: {_counts(Counter(p.file_type for p in planned))}",
    ]
    if not dry_run:
        lines.append(f"Failed: {by_outcome['failed']}")
    compressed = [c for c in report["compression"] if c["used"] == "compressed"]
    lines += [
        f"Skipped, already loaded: {by_outcome['skipped']}",
        f"Skipped, duplicate content: {by_outcome['duplicate']}",
        f"Not loaded, type not supported: {_counts(unsupported)}",
        f"Not found: {by_outcome['not found']}",
        f"Problems: {_counts(problems)}",
        f"{'Would store' if dry_run else 'Stored'}: {_mb(report['bytes_stored'])}"
        f" (without compression and dedupe: "
        f"{_mb(report['bytes_without_compression_and_dedupe'])})",
        f"  saved by compression: {_mb(report['bytes_saved_by_compression'])}"
        f" ({len(compressed)} of {len(report['compression'])} PDFs tried)",
        f"  saved by dedupe: {_mb(report['bytes_saved_by_dedupe'])}"
        f" ({report['duplicate_copies']} copies)",
        f"  not stored, over 20 MB: {_mb(report['bytes_over_20_mb'])}"
        f" ({report['files_over_20_mb']} files)",
        f"Wall time: {report['wall_seconds']} s, HTTP requests: {report['http_requests']}",
    ]
    if not dry_run:
        lines += [
            f"Uploaded: {report['files_uploaded']} files, {_mb(report['bytes_uploaded'])},"
            f" {report['upload_mb_per_second']} MB/s",
            f"Upload latency: p50 {latency['p50']} s, p95 {latency['p95']} s,"
            f" max {latency['max']} s",
        ]
    return "\n".join(lines)


def run(
    argv: Sequence[str] | None = None,
    env: Mapping[str, str] | None = None,
    transport: Transport | None = None,
) -> int:
    parser = _parser()
    args = parser.parse_args(argv)
    if args.undo is None and (not args.tabs or args.drive is None):
        parser.error("give the tab CSVs and --drive, or --undo <manifest>")
    env = os.environ if env is None else env
    url = env.get("SUPABASE_URL", "").strip()
    key = env.get("SUPABASE_SECRET_KEY", "").strip()
    metrics = Metrics()
    try:
        if args.undo is not None:
            if not args.undo.is_file():
                raise LoadError(f"{args.undo}: no such manifest, nothing to undo")
            listed = Manifest(args.undo, url or None)
            client = None if args.dry_run else _connect(url, key, transport, metrics)
            return undo(listed, client)
        rows = [row for tab in args.tabs for row in read_tab(tab)]
        found = plan(rows, args.drive)
        outcomes = list(found.not_loaded)
        manifest: Manifest | None = None
        if not args.dry_run or url:
            manifest = Manifest(args.manifest or _manifest_path(args.out_dir, url), url)
        candidates = [measure(p) for p in found.loadable]
        if args.sample is not None:
            # Select before checking the manifest so a retry keeps the same sample.
            unique, _ = dedupe(candidates)
            selected = {
                (c.sha256, c.planned.access_level) for c in choose_sample(unique, args.sample)
            }
            candidates = [c for c in candidates if (c.sha256, c.planned.access_level) in selected]
        # Check every file against the manifest before dedupe, so a loaded file whose level
        # changed is reported even when it now matches a copy.
        fresh: list[Candidate] = []
        for candidate in candidates:
            previous = already_loaded(candidate, manifest) if manifest else None
            if previous is None:
                fresh.append(candidate)
            else:
                outcomes.append(previous)
        to_load, copies = dedupe(fresh)
        client = None if args.dry_run else _start(args, found, url, key, transport, metrics)
        with tempfile.TemporaryDirectory() as temp_dir:
            job = Job(
                client=client,
                owner=args.owner or "",
                manifest=manifest if client else None,
                compress_over=int(args.compress_pdf_over * MB),
                ghostscript=shutil.which("gs"),
                temp_dir=Path(temp_dir),
                metrics=metrics,
            )
            with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
                done = pool.map(lambda candidate: load(candidate, job), to_load)
                for number, outcome in enumerate(done, start=1):
                    outcomes.append(outcome)
                    if client is not None:
                        print(f"[{number}/{len(to_load)}] {outcome.outcome}: {outcome.row.name}")
        by_row = {o.row: o for o in outcomes}
        for copy, first in copies:
            original = by_row[first.planned.row]
            if original.outcome in ("loaded", "would load"):
                outcomes.append(duplicate_outcome(copy, first, args.drive))
            else:
                outcomes.append(
                    Outcome(copy.planned.row, original.outcome, original.reason, size=copy.size)
                )
    except LoadError as exc:
        print(f"Stopped: {exc}", file=sys.stderr)
        return 2
    results = args.out_dir / f"results-{datetime.now(UTC):%Y%m%dT%H%M%S%fZ}-{uuid.uuid4().hex}.csv"
    write_results(
        [o for o in outcomes if o.outcome not in ("loaded", "would load", "skipped")], results
    )
    report = metrics_report(outcomes, metrics, args.dry_run)
    print(summary(found, outcomes, report))
    print(f"Not loaded rows and reasons: {results}")
    if args.json is not None:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    return 1 if any(o.outcome == "failed" for o in outcomes) else 0


def _connect(url: str, key: str, transport: Transport | None, metrics: Metrics) -> Supabase:
    missing = [n for n, value in (("SUPABASE_URL", url), ("SUPABASE_SECRET_KEY", key)) if not value]
    if missing:
        raise LoadError(f"missing environment variable(s): {', '.join(missing)}")
    return Supabase(url, key, transport, metrics)


def _start(
    args: argparse.Namespace,
    found: Plan,
    url: str,
    key: str,
    transport: Transport | None,
    metrics: Metrics,
) -> Supabase:
    """Every check that must pass before the first write."""
    levels = [o for o in found.not_loaded if o.outcome == "problem" and "level" in o.reason]
    if levels:
        raise LoadError(
            f"{len(levels)} row(s) have no valid level; ask the Project Leader, then re-export "
            "(see --dry-run for the list)"
        )
    if args.owner is None:
        raise LoadError("--owner <profile uuid> is required for a real run")
    client = _connect(url, key, transport, metrics)
    client.check_bucket()
    client.check_owner(args.owner)
    return client


def _manifest_path(out_dir: Path, url: str) -> Path:
    return out_dir / f"manifest-{urlparse(url).netloc or 'unknown'}.json"


def _owner(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not a uuid: {value}") from exc


def _positive(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError(f"must be 1 or more: {value}")
    return number


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Load the listed Drive files into Storage (#387).")
    parser.add_argument("tabs", nargs="*", type=Path, help="file-list tabs exported as CSV")
    parser.add_argument("--drive", type=Path, help="the downloaded Drive folders")
    parser.add_argument("--owner", type=_owner, help="profile uuid that owns the documents")
    parser.add_argument("--dry-run", action="store_true", help="match, compress, count; no network")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument(
        "--manifest", type=Path, help="default: one per Supabase project in --out-dir"
    )
    parser.add_argument(
        "--compress-pdf-over", type=float, default=5, metavar="MB", help="default 5"
    )
    parser.add_argument(
        "--sample", type=_positive, metavar="N", help="load N files, for a benchmark"
    )
    parser.add_argument(
        "--concurrency", type=_positive, default=4, help="parallel files, default 4"
    )
    parser.add_argument("--json", type=Path, help="also write the metrics to this file")
    parser.add_argument(
        "--undo", type=Path, metavar="MANIFEST", help="delete the objects and rows it lists"
    )
    return parser


if __name__ == "__main__":
    sys.exit(run())
