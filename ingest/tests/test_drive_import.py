"""Synthetic Google, PostgREST and embedding transports. Never use real credentials."""

from __future__ import annotations

import io
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from docx import Document

from ai.embedder import TASK_DOCUMENT, GeminiEmbedder
from drive_import import __main__ as app
from drive_import.budget import MAX_NANODOLLARS, Budget, BudgetError
from drive_import.source import TABS, Drive, Source, parse_tabs
from repositories.documents import RepositoryError
from repositories.drive_index import DriveIndex

OWNER = "11111111-1111-4111-8111-111111111111"
SHEET = "example_sheet"
HEADER = ["Name", "Type", "Link", "Level", "Note"]


def tabs() -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = [{"range": f"'{tab}'!A1:J4", "values": [HEADER]} for tab in TABS]
    data[0]["values"].append(
        ["Secret", "CSV", "https://drive.google.com/file/d/example_file/view", "EBMB"]
    )
    data[1]["values"].append(["Image", "PNG", "", "Member"])
    data[2]["values"].append(["", "", "", "", "note"])
    return data


@pytest.mark.parametrize(
    ("column", "bad"),
    [(0, "../bad"), (1, ""), (2, "https://other/file/d/example_file"), (3, ""), (3, "Member")],
)
def test_invalid_listing(column: int, bad: str) -> None:
    data = tabs()
    data[0]["values"][1][column] = bad
    with pytest.raises(ValueError, match="invalid|missing"):
        parse_tabs(data)


def test_duplicate_id_across_levels() -> None:
    data = tabs()
    data[1]["values"].append([*data[0]["values"][1][:3], "Member"])
    with pytest.raises(ValueError, match="repeated"):
        parse_tabs(data)


@pytest.mark.parametrize(
    ("request_cents", "limit"), [("0", "20"), ("-1", "1"), ("1", ""), ("21", "20"), ("1.5", "5")]
)
def test_cost_ceiling(request_cents: str, limit: str) -> None:
    assert app.live_budget("preview", request_cents, limit) is None
    with pytest.raises(ValueError, match="positive"):
        app.live_budget("index", request_cents, limit)


def test_retry_also_costs_money() -> None:
    calls = []

    def send(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        calls.append(url)
        return 503, {}

    budget = Budget(1, send)
    worker = GeminiEmbedder("test", transport=budget, sleep=lambda _: None)
    with pytest.raises(BudgetError):
        worker.embed(["text"] * 17, TASK_DOCUMENT)
    assert len(calls) == 1
    assert budget.reserved == 17 * MAX_NANODOLLARS


class FakeDrive:
    def __init__(self) -> None:
        self.data = tabs()
        self.version = "1"
        self.downloads = 0
        self.content: bytes | None = None
        self.mime = "text/csv"
        self.client = httpx.Client(transport=httpx.MockTransport(self.get))
        self.drive = Drive(self.client, SimpleNamespace(valid=True, token="example"))

    def get(self, r: httpx.Request) -> httpx.Response:
        assert r.method == "GET"
        if r.url.host == "sheets.googleapis.com":
            assert r.url.params.get_list("ranges") == [f"'{x}'!A:J" for x in TABS]
            return httpx.Response(200, json={"valueRanges": self.data})
        assert r.url.host == "www.googleapis.com"
        if "fields" in r.url.params:
            return httpx.Response(
                200,
                json={
                    "version": self.version,
                    "mimeType": self.mime,
                    "sha256Checksum": "testdigest",
                },
            )
        assert r.url.params["alt"] == "media"
        self.downloads += 1
        return httpx.Response(
            200, content=self.content or f"Party,Guests\nPrivate,{self.version}\n".encode()
        )


def test_preview_no_writes_or_embeddings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_PAID_API_KEY", raising=False)
    google = FakeDrive()
    google.data[1]["values"] += [
        ["Other", "CSV", "https://drive.google.com/file/d/example_other/view", "Member"],
        ["Copy", "CSV", "https://drive.google.com/file/d/example_copy/view", "Member"],
    ]
    job = app.Importer(google.drive, None, None)
    job.execute(SHEET)
    assert google.downloads == 2
    assert job.stats["member"] == 1
    assert job.stats["ebmb"] == 1
    assert job.stats["planned_chunks"] == 2
    assert job.stats["unsupported"] == 1
    assert job.stats["duplicates"] == 1
    assert "Private" not in job.report()
    assert "Secret" not in job.report()


def test_social_export_keeps_source(tmp_path: Path) -> None:
    doc = Document()
    doc.add_heading("2026-03-03 A post", level=2)
    doc.add_paragraph("Link: https://example.org/post\nText: " + "caption " * 400 + "\nMedia: none")
    buf = io.BytesIO()
    doc.save(buf)

    def read(r: httpx.Request) -> httpx.Response:
        if r.url.path.endswith("/export"):
            assert r.url.params["mimeType"].endswith("wordprocessingml.document")
            return httpx.Response(200, content=buf.getvalue())
        return httpx.Response(
            200, json={"version": "1", "mimeType": "application/vnd.google-apps.document"}
        )

    drive = Drive(
        httpx.Client(transport=httpx.MockTransport(read)), SimpleNamespace(valid=True, token="test")
    )
    s = Source(
        "Social content",
        2,
        "example_file",
        "FinTech Club posts, Facebook, 2026.docx",
        "docx",
        "member",
    )
    path = drive.download(s, drive.metadata(s), tmp_path)
    ctx = app.prepare(s, path)
    assert len(ctx.chunks) > 1
    assert all("https://example.org/post" in c.text for c in ctx.chunks)


class Database:
    def __init__(self) -> None:
        self.row: dict[str, Any] = {}
        self.writes = 0

    def request(
        self, method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        assert url.startswith("https://test.supabase.co/rest/v1/")
        if headers["apikey"] == "test":
            assert headers["Authorization"] == "Bearer test"
        if method == "GET":
            if "profiles?" in url:
                assert "role=eq.admin" in url
                assert "status=eq.active" in url
                return 200, [{"user_id": OWNER}]
            if "offset=1" in url or not self.row:
                return 200, []
            if "content_hash" in url:
                return 200, [{**self.row, "chunks": self.row.get("stored", [])[:1]}]
            return 200, [{**self.row, "chunks": [{"count": len(self.row.get("stored", []))}]}]
        self.writes += 1
        if url.endswith("/documents"):
            assert not self.row
            self.row.update(body)
        elif url.endswith("acquire_processing_lock"):
            self.row["status"] = "processing"
            return 200, [{"acquired": True}]
        elif url.endswith("replace_document_chunks"):
            self.row.update(
                status=body["p_status"],
                stored=body["p_chunks"],
                content_hash=body["p_content_hash"],
            )
        elif method == "PATCH":
            self.row.update(body)
            return 200, [{"id": self.row["id"]}]
        else:
            raise AssertionError(url)
        return 201, {}


@pytest.fixture
def index(monkeypatch: pytest.MonkeyPatch) -> tuple[DriveIndex, Database]:
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test")
    monkeypatch.setenv("SUPABASE_URL", "https://test.supabase.co")
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "test")
    db = Database()
    repo = DriveIndex(OWNER)
    monkeypatch.setattr(repo, "_transport", db.request)
    return repo, db


def embed(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    assert headers["x-goog-api-key"] == "test"
    return 200, {"embeddings": [{"values": [1.0] * 768} for _ in body["requests"]]}


def test_live_retry_and_changed_revision(index: tuple[DriveIndex, Database]) -> None:
    repo, db = index
    google = FakeDrive()
    budget = Budget(10, embed)
    job = app.Importer(google.drive, repo, budget)
    job.execute(SHEET)
    assert job.stats["verified"] == 1
    assert db.row["status"] == "ready"
    assert db.row["access_level"] == "ebmb"
    assert db.row["owner"] == OWNER
    assert db.row["storage_path"].startswith("drive:")
    assert "example_file" not in str(db.row)
    initial = db.row["id"]
    writes = db.writes
    app.Importer(google.drive, repo, budget).execute(SHEET)
    assert google.downloads == 1
    assert db.writes == writes
    google.version = "2"
    app.Importer(google.drive, repo, budget).execute(SHEET)
    assert google.downloads == 2
    assert db.row["id"] == initial
    assert "2" in db.row["stored"][0]["text"]
    assert budget.reserved == 2 * MAX_NANODOLLARS
    google.data[0]["values"][1][0] = "Renamed"
    app.Importer(google.drive, repo, budget).execute(SHEET)
    assert budget.reserved == 3 * MAX_NANODOLLARS
    assert db.row["name"] == "Renamed.csv"
    assert "Secret" not in job.report()


@pytest.mark.parametrize("levels", [{}, {"doc": "member"}])
def test_reconcile_before_writes(
    index: tuple[DriveIndex, Database], levels: dict[str, str]
) -> None:
    repo, db = index
    db.row.update(id="doc", access_level="ebmb")
    with pytest.raises(RepositoryError):
        repo.inventory(levels)
    assert db.writes == 0


def test_stop_before_mutating_next_file(index: tuple[DriveIndex, Database]) -> None:
    repo, db = index
    job = app.Importer(FakeDrive().drive, repo, Budget(1, embed, reserved=32 * MAX_NANODOLLARS))
    job.execute(SHEET)
    assert job.stats["budget_stops"] == 1
    assert db.writes == 0


def test_preview_entrypoint(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeDrive()
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    monkeypatch.setenv("DRIVE_SHEET_ID", SHEET)
    monkeypatch.setenv("IMPORT_MODE", "preview")
    monkeypatch.setattr(app, "credentials", lambda: fake.drive.reader)
    monkeypatch.setattr(app, "Drive", lambda client, reader: fake.drive)
    monkeypatch.setattr("logging.disable", lambda *_: None)
    assert app.main() == 0
    assert "planned chunks = 1" in summary.read_text()
    assert "Secret" not in summary.read_text()


def test_failed_embedding_resumes_without_duplicate(index: tuple[DriveIndex, Database]) -> None:
    repo, db = index
    google = FakeDrive()

    def reject(
        url: str, headers: dict[str, str], body: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        return 400, {"error": "sensitive text"}

    job = app.Importer(google.drive, repo, Budget(10, reject))
    job.execute(SHEET)
    assert db.row["status"] == "failed"
    assert "sensitive text" not in job.report()
    assert "sensitive text" not in db.row["error"]
    key = db.row["id"]
    app.Importer(google.drive, repo, Budget(10, embed)).execute(SHEET)
    assert db.row["status"] == "ready"
    assert db.row["id"] == key


def test_metadata_only_change_needs_no_budget(index: tuple[DriveIndex, Database]) -> None:
    repo, db = index
    google = FakeDrive()
    google.content = b"Party,Guests\nPrivate,1\n"
    app.Importer(google.drive, repo, Budget(1, embed)).execute(SHEET)
    previous = db.row["storage_path"]
    google.version = "2"
    budget = Budget(1, embed, reserved=32 * MAX_NANODOLLARS)
    job = app.Importer(google.drive, repo, budget)
    job.execute(SHEET)
    assert job.stats["verified"] == 1
    assert db.row["storage_path"] != previous
    assert budget.reserved == 32 * MAX_NANODOLLARS


def test_member_copy_cannot_bypass_social_validation() -> None:
    google = FakeDrive()
    google.data[0]["values"] = [HEADER]
    google.data[1]["values"].append(
        ["Ordinary", "DOCX", "https://drive.google.com/file/d/member_file", "Member"]
    )
    google.data[2]["values"].append(
        [
            "FinTech Club posts, Facebook, 2026",
            "DOCX",
            "https://drive.google.com/file/d/social_file",
            "Member",
        ]
    )
    doc = Document()
    doc.add_paragraph("Valid member file without the yearly template")
    buf = io.BytesIO()
    doc.save(buf)
    google.content = buf.getvalue()
    google.mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    job = app.Importer(google.drive, None, None)
    job.execute(SHEET)
    assert job.stats["member"] == 1
    assert job.failures == ["Social content row 3 (ValueError)"]


def test_wrong_drive_type_never_reaches_embedder(index: tuple[DriveIndex, Database]) -> None:
    repo, db = index
    google = FakeDrive()
    google.mime = "text/html"
    google.content = b"<html>\n<body>Not a CSV</body>\n</html>\n"
    budget = Budget(1, embed)
    job = app.Importer(google.drive, repo, budget)
    job.execute(SHEET)
    assert job.stats["failed"] == 1
    assert google.downloads == db.writes == budget.reserved == 0


@pytest.mark.parametrize(
    ("admins", "configured", "accepted"),
    [
        ([OWNER], "", True),
        ([OWNER], "invalid", False),
        ([], "", False),
        ([OWNER, "22222222-2222-4222-8222-222222222222"], "", False),
        ([OWNER, "22222222-2222-4222-8222-222222222222"], OWNER, True),
        ([OWNER], "22222222-2222-4222-8222-222222222222", False),
    ],
)
def test_admin_selection(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    admins: list[str],
    configured: str,
    accepted: bool,
) -> None:
    fake = FakeDrive()
    db = Database()
    summary = tmp_path / "summary.md"
    for key, value in {
        "GITHUB_STEP_SUMMARY": str(summary),
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_REF": "refs/heads/main",
        "DRIVE_SHEET_ID": SHEET,
        "IMPORT_MODE": "index",
        "RUN_CENTS": "1",
        "MAX_CENTS": "1",
        "SUPABASE_PROJECT_ID": "test",
        "SUPABASE_SECRET_KEY": "sb_secret_synthetic",
        "ADMIN_PROFILE_ID": configured,
        "GEMINI_PAID_API_KEY": "test",
    }.items():
        monkeypatch.setenv(key, value)

    def request(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        assert headers["apikey"] == "sb_secret_synthetic"
        assert "Authorization" not in headers
        if "profiles?" in url:
            params = httpx.URL(url).params
            assert params["role"] == "eq.admin"
            assert params["status"] == "eq.active"
            assert params["limit"] == "2"
            match = params.get("user_id")
            return 200, [{"user_id": uid} for uid in admins if not match or match == "eq." + uid]
        return db.request(method, url, body, headers)

    monkeypatch.setattr("repositories.documents._httpx_transport", request)
    monkeypatch.setattr(app, "credentials", lambda: fake.drive.reader)
    monkeypatch.setattr(app, "Drive", lambda client, reader: fake.drive)
    monkeypatch.setattr(app, "Budget", lambda cents: Budget(cents, embed))
    monkeypatch.setattr("logging.disable", lambda *_: None)
    assert app.main() == (0 if accepted else 1)
    report = summary.read_text()
    assert OWNER not in report
    assert "sb_secret" not in report
    if accepted:
        assert db.row["owner"] == OWNER
        assert db.row["status"] == "ready"
    else:
        assert "ADMIN_PROFILE_ID" in report
        assert db.writes == fake.downloads == 0
