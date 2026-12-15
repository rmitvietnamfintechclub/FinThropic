"""Tests for scripts/load-drive-files.py (#387): matching, levels, re-runs, early stops, and
the free-plan savings (compression, dedupe), sample, metrics and undo.

Only small synthetic files in tmp_path; every network call goes to a fake transport.
"""

from __future__ import annotations

import csv
import importlib.util
import json
import sys
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from tests.pdf_factory import text_pdf

_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "load-drive-files.py"
_spec = importlib.util.spec_from_file_location("load_drive_files", _SCRIPT)
assert _spec is not None
assert _spec.loader is not None
loader: Any = importlib.util.module_from_spec(_spec)
sys.modules["load_drive_files"] = loader
_spec.loader.exec_module(loader)

COLUMNS = ["Year", "Category", "Folder path", "Name", "Type", "Link", "Level", "Last modified"]
OWNER = "11111111-1111-4111-8111-111111111111"
ENV = {"SUPABASE_URL": "https://test.supabase.co", "SUPABASE_SECRET_KEY": "fake-secret"}


class FakeTransport:
    """Answers like Supabase: bucket and owner exist, inserts and uploads succeed."""

    def __init__(self, bucket_status: int = 200, upload_status: int = 200) -> None:
        self.bucket_status = bucket_status
        self.upload_status = upload_status
        self.calls: list[tuple[str, str, dict[str, str], bytes | None]] = []

    def __call__(
        self, method: str, url: str, headers: dict[str, str], content: bytes | None
    ) -> tuple[int, Any]:
        self.calls.append((method, url, headers, content))
        if "/storage/v1/bucket/" in url:
            return self.bucket_status, {"name": "documents"}
        if "/rest/v1/profiles" in url:
            return 200, [{"user_id": OWNER}]
        if "/storage/v1/object/" in url:
            return self.upload_status, {}
        return 201, {}

    def inserts(self) -> list[dict[str, Any]]:
        return [
            json.loads(content or b"{}")
            for method, url, _, content in self.calls
            if method == "POST" and url.endswith("/rest/v1/documents")
        ]

    def methods(self, fragment: str) -> list[str]:
        return [method for method, url, _, _ in self.calls if fragment in url]


class NoNetwork:
    def __call__(self, *args: object) -> tuple[int, Any]:
        raise AssertionError("the dry run must not touch the network")


def _file(root: Path, relative: str, content: bytes | None = None) -> Path:
    """Each file gets its own bytes unless a test gives some, so none is a duplicate by accident."""
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(relative.encode() if content is None else content)
    return path


def _tab(path: Path, rows: list[dict[str, str]]) -> Path:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        for row in rows:
            writer.writerow({column: row.get(column, "") for column in COLUMNS})
    return path


def _row(folder: str, name: str, type_: str, level: str, year: str = "2026.0") -> dict[str, str]:
    return {"Year": year, "Folder path": folder, "Name": name, "Type": type_, "Level": level}


@pytest.fixture
def drive(tmp_path: Path) -> Path:
    root = tmp_path / "drive"
    _file(root, "Document - FinThropic/2025/Executive Board/Plans/plan.docx", b"plan 2025")
    _file(root, "Document - FinThropic/2026/Executive Board/Plans/plan.docx", b"plan 2026")
    _file(root, "Document - FinThropic/2026/Executive Board/Budget/budget.xlsx")
    # macOS keeps names decomposed (NFD); the sheet has them composed (NFC).
    _file(root, unicodedata.normalize("NFD", "Member Assets 2026/Resources/Học phí.pdf"))
    _file(root, "Member Assets 2026/Resources/Charter.docx.docx")  # Drive adds the suffix
    _file(root, "FinThropic converted/Converted - Links (Member).docx")
    _file(root, "Member Assets 2026/Resources/photo.jpg")
    _file(root, "Member Assets 2026/Resources/.DS_Store")
    return root


def _plan(tmp_path: Path, drive: Path, rows: list[dict[str, str]], tab: str = "Files") -> Any:
    rows_read = loader.read_tab(_tab(tmp_path / f"{tab}.csv", rows))
    return loader.plan(rows_read, drive)


def test_rows_match_files_by_folder_suffix_year_and_composed_name(
    tmp_path: Path, drive: Path
) -> None:
    found = _plan(
        tmp_path,
        drive,
        [
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2025.0"),
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
            _row("Member Assets 2026 / Resources", "Học phí.pdf", "PDF", "Member"),
            _row("Member Assets 2026 / Resources", "Charter.docx", "DOCX", "Member"),
            _row(
                "FinThropic converted", "Converted - Links (Member)", "GDOC", "Member", "2025-2026"
            ),
        ],
    )

    assert found.not_loaded == []
    paths = [str(item.path.relative_to(drive)) for item in found.loadable]
    assert paths[0] == "Document - FinThropic/2025/Executive Board/Plans/plan.docx"
    assert paths[1] == "Document - FinThropic/2026/Executive Board/Budget/budget.xlsx"
    assert [item.file_type for item in found.loadable] == ["docx", "xlsx", "pdf", "docx", "docx"]
    assert found.loadable[4].upload_name == "Converted - Links (Member).docx"
    assert found.loadable[3].upload_name == "Charter.docx"
    assert found.renamed_on_disk == 2


def test_missing_file_and_ambiguous_match_are_listed_not_loaded(
    tmp_path: Path, drive: Path
) -> None:
    found = _plan(
        tmp_path,
        drive,
        [
            _row("Executive Board / Plans", "gone.docx", "DOCX", "EBMB"),
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2025-2026"),
            _row("Executive Board / Plans", "plan.pdf", "PDF", "EBMB"),
        ],
    )

    assert found.loadable == []
    assert [(item.outcome, item.reason) for item in found.not_loaded] == [
        ("not found", "no file at this folder and name"),
        ("problem", "2 files match this folder and name"),
        ("not found", "no file at this folder and name"),
    ]


def test_row_never_takes_the_file_of_another_year(tmp_path: Path, drive: Path) -> None:
    (drive / "Document - FinThropic/2025/Executive Board/Plans/plan.docx").unlink()

    found = _plan(
        tmp_path, drive, [_row("Executive Board / Plans", "plan.docx", "DOCX", "Member", "2025.0")]
    )

    assert found.loadable == []
    assert [item.outcome for item in found.not_loaded] == ["not found"]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("EBMB", "ebmb"), ("Member", "member"), ("member", "member"), ("", None), ("Admin", None)],
)
def test_level_comes_only_from_the_level_column(raw: str, expected: str | None) -> None:
    assert loader.access_level(raw) == expected


def test_row_without_a_valid_level_is_a_problem_and_never_guessed(
    tmp_path: Path, drive: Path
) -> None:
    found = _plan(
        tmp_path,
        drive,
        [
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", ""),
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", "Board"),
        ],
    )

    assert found.loadable == []
    assert [item.reason for item in found.not_loaded] == [
        "no level",
        "level 'Board' is not EBMB or Member",
    ]


def test_unsupported_types_are_listed_with_their_reason(tmp_path: Path, drive: Path) -> None:
    found = _plan(
        tmp_path,
        drive,
        [
            _row("Member Assets 2026 / Resources", "photo.jpg", "JPG", "Member"),
            _row("Member Assets 2026 / Resources", "Form.url", "URL", "Member"),
        ],
    )

    assert found.loadable == []
    assert [(item.outcome, item.reason) for item in found.not_loaded] == [
        ("not supported", "type JPG not supported"),
        ("not supported", "type URL not supported"),
    ]


def test_unreadable_and_require_access_tabs_are_refused(tmp_path: Path) -> None:
    for tab in ("Unreadable", "Require access"):
        path = _tab(tmp_path / f"{tab}.csv", [])
        with pytest.raises(loader.LoadError, match="never loaded"):
            loader.read_tab(path)


def test_refused_tabs_are_found_under_the_sheet_export_name(tmp_path: Path) -> None:
    path = _tab(tmp_path / "Club file list - Require access.csv", [])
    with pytest.raises(loader.LoadError, match="never loaded"):
        loader.read_tab(path)


def test_storage_key_is_ascii_and_keeps_the_readable_name() -> None:
    assert loader.storage_name("Học phí [Đợt 1].pdf") == "Hoc phi _Dot 1_.pdf"
    assert loader.storage_name("Plan (v2) & notes.docx") == "Plan (v2) & notes.docx"


def _args(tmp_path: Path, drive: Path, tab: Path, *extra: str) -> list[str]:
    return [str(tab), "--drive", str(drive), "--out-dir", str(tmp_path / "out"), *extra]


def test_dry_run_makes_no_network_call_and_needs_no_credentials(
    tmp_path: Path, drive: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    tab = _tab(
        tmp_path / "Member.csv",
        [
            _row("Member Assets 2026 / Resources", "Học phí.pdf", "PDF", "Member"),
            _row("Member Assets 2026 / Resources", "photo.jpg", "JPG", "Member"),
            _row("Member Assets 2026 / Resources", "gone.pdf", "PDF", "Member"),
        ],
    )

    code = loader.run(_args(tmp_path, drive, tab, "--dry-run"), env={}, transport=NoNetwork())

    out = capsys.readouterr().out
    assert code == 0
    assert "Would load: 1 (member 1)" in out
    assert "Not loaded, type not supported: 1 (JPG 1)" in out
    assert "Not found: 1" in out
    results = next((tmp_path / "out").glob("results-*.csv")).read_text(encoding="utf-8")
    assert "gone.pdf" in results
    assert "type JPG not supported" in results


def test_dry_run_with_credentials_still_makes_no_network_call(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )

    assert loader.run(_args(tmp_path, drive, tab, "--dry-run"), env=ENV, transport=NoNetwork()) == 0


@pytest.mark.parametrize("missing", ["SUPABASE_URL", "SUPABASE_SECRET_KEY"])
def test_real_run_stops_before_any_call_without_credentials(
    tmp_path: Path, drive: Path, missing: str, capsys: pytest.CaptureFixture[str]
) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )
    env = {name: value for name, value in ENV.items() if name != missing}
    transport = FakeTransport()

    code = loader.run(_args(tmp_path, drive, tab, "--owner", OWNER), env=env, transport=transport)

    assert code == 2
    assert transport.calls == []
    assert missing in capsys.readouterr().err


def test_real_run_stops_before_any_write_without_the_bucket(
    tmp_path: Path, drive: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )
    transport = FakeTransport(bucket_status=404)

    code = loader.run(_args(tmp_path, drive, tab, "--owner", OWNER), env=ENV, transport=transport)

    assert code == 2
    assert [method for method, *_ in transport.calls] == ["GET"]
    assert "no Storage bucket 'documents'" in capsys.readouterr().err


def test_real_run_stops_before_any_call_when_a_level_is_missing(
    tmp_path: Path, drive: Path
) -> None:
    tab = _tab(
        tmp_path / "Files.csv",
        [
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
            _row("Member Assets 2026 / Resources", "Học phí.pdf", "PDF", ""),
        ],
    )
    transport = FakeTransport()

    code = loader.run(_args(tmp_path, drive, tab, "--owner", OWNER), env=ENV, transport=transport)

    assert code == 2
    assert transport.calls == []


def test_real_run_requires_an_owner(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )
    transport = FakeTransport()

    assert loader.run(_args(tmp_path, drive, tab), env=ENV, transport=transport) == 2
    assert transport.calls == []


def test_real_run_inserts_uploading_row_then_uploads_to_its_id(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Member.csv",
        [_row("Member Assets 2026 / Resources", "Học phí.pdf", "PDF", "Member")],
    )
    transport = FakeTransport()

    code = loader.run(_args(tmp_path, drive, tab, "--owner", OWNER), env=ENV, transport=transport)

    assert code == 0
    [inserted] = transport.inserts()
    assert inserted["name"] == "Học phí.pdf"
    assert inserted["file_type"] == "pdf"
    assert inserted["access_level"] == "member"
    assert inserted["owner"] == OWNER
    assert inserted["status"] == "uploading"
    assert inserted["storage_path"] == f"{inserted['id']}/Hoc phi.pdf"
    assert "content_hash" not in inserted  # the worker writes it once it has indexed the file
    [(_, upload_url, headers, content)] = [
        call for call in transport.calls if "/storage/v1/object/" in call[1]
    ]
    assert upload_url.endswith(f"/storage/v1/object/documents/{inserted['id']}/Hoc%20phi.pdf")
    assert headers["Content-Type"] == "application/pdf"
    assert headers["x-upsert"] == "false"
    assert (
        content
        == (drive / "Member Assets 2026/Resources")
        .joinpath(unicodedata.normalize("NFD", "Học phí.pdf"))
        .read_bytes()
    )


def test_second_run_skips_files_already_loaded(
    tmp_path: Path, drive: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    tab = _tab(
        tmp_path / "Files.csv",
        [
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2026.0"),
        ],
    )
    args = _args(tmp_path, drive, tab, "--owner", OWNER)
    assert loader.run(args, env=ENV, transport=FakeTransport()) == 0
    capsys.readouterr()

    second = FakeTransport()
    assert loader.run(args, env=ENV, transport=second) == 0

    assert second.inserts() == []
    assert second.methods("/storage/v1/object/") == []
    assert "Skipped, already loaded: 2" in capsys.readouterr().out


def test_same_folder_and_name_in_two_years_are_two_manifest_entries(
    tmp_path: Path, drive: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # The real sheet has 27 such pairs; keyed by folder and name only, the second year overwrote
    # the first, so a re-run called the file "changed" and --undo would have missed it.
    tab = _tab(
        tmp_path / "Files.csv",
        [
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2025.0"),
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2026.0"),
        ],
    )
    args = _args(tmp_path, drive, tab, "--owner", OWNER)
    first = FakeTransport()
    assert loader.run(args, env=ENV, transport=first) == 0
    assert len(first.inserts()) == 2
    capsys.readouterr()

    second = FakeTransport()
    assert loader.run(args, env=ENV, transport=second) == 0

    assert second.inserts() == []
    out = capsys.readouterr().out
    assert "Skipped, already loaded: 2" in out
    assert "Problems: 0" in out


def test_changed_file_or_level_is_not_loaded_twice(tmp_path: Path, drive: Path) -> None:
    rows = [
        _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
        _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2026.0"),
    ]
    args = _args(tmp_path, drive, _tab(tmp_path / "Files.csv", rows), "--owner", OWNER)
    assert loader.run(args, env=ENV, transport=FakeTransport()) == 0

    _file(drive, "Document - FinThropic/2026/Executive Board/Budget/budget.xlsx", b"new numbers")
    rows[1]["Level"] = "Member"
    _tab(tmp_path / "Files.csv", rows)
    second = FakeTransport()
    assert loader.run(args, env=ENV, transport=second) == 0

    assert second.inserts() == []
    results = sorted((tmp_path / "out").glob("results-*.csv"))[-1].read_text(encoding="utf-8")
    assert "the file changed since it was loaded" in results
    assert "loaded as ebmb, now member" in results


def test_level_change_is_reported_even_when_the_file_now_matches_a_copy(
    tmp_path: Path, drive: Path
) -> None:
    for name in ("a.pdf", "b.pdf"):
        _file(drive, f"Member Assets 2026/Resources/{name}", b"same bytes")
    a = _row("Member Assets 2026 / Resources", "a.pdf", "PDF", "Member")
    b = _row("Member Assets 2026 / Resources", "b.pdf", "PDF", "EBMB")
    options = ["--drive", str(drive), "--out-dir", str(tmp_path / "out"), "--owner", OWNER]
    first, second = tmp_path / "Member.csv", tmp_path / "Files.csv"
    _tab(first, [a])
    _tab(second, [b])
    assert loader.run([str(first), str(second), *options], env=ENV, transport=FakeTransport()) == 0

    a["Level"] = "EBMB"
    _tab(first, [a])
    rerun = FakeTransport()
    assert loader.run([str(second), str(first), *options], env=ENV, transport=rerun) == 0

    assert rerun.inserts() == []
    results = sorted((tmp_path / "out").glob("results-*.csv"))[-1].read_text(encoding="utf-8")
    assert "loaded as member, now ebmb" in results


def test_failed_upload_removes_the_row_and_is_retried_next_run(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )
    args = _args(tmp_path, drive, tab, "--owner", OWNER)
    failing = FakeTransport(upload_status=400)

    assert loader.run(args, env=ENV, transport=failing) == 1
    [inserted] = failing.inserts()
    assert failing.methods(f"documents?id=in.({inserted['id']})") == ["DELETE"]

    retry = FakeTransport()
    assert loader.run(args, env=ENV, transport=retry) == 0
    assert len(retry.inserts()) == 1


def test_manifest_of_another_project_is_refused(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"supabase_url": "https://prod.supabase.co", "files": []}))
    transport = FakeTransport()

    args = _args(tmp_path, drive, tab, "--owner", OWNER, "--manifest", str(manifest))
    assert loader.run(args, env=ENV, transport=transport) == 2
    assert transport.inserts() == []


def _pdf(path: Path, pages: int = 2, padding: int = 0) -> Path:
    """A text PDF; padding adds a comment after %%EOF, so the file is bigger with the same text."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text_pdf(str(path), pages=pages)
    with path.open("ab") as handle:
        handle.write(b"\n%" + b"x" * padding + b"\n")
    return path


def _candidate(path: Path, level: str = "ebmb") -> Any:
    row = loader.Row("Files", 2, "Folder", path.name, path.suffix[1:].upper(), level, "2026")
    planned = loader.Planned(row, level, path.suffix[1:], path, path.name)
    return loader.measure(planned)


def _fake_gs(pages: int, padding: int = 0) -> Any:
    def compress(source: Path, target: Path, ghostscript: str) -> None:
        _pdf(target, pages=pages, padding=padding)

    return compress


@pytest.mark.parametrize(
    ("gs_pages", "gs_padding", "used", "reason"),
    [
        (2, 0, "compressed", "same text on every page"),
        (3, 0, "original", "the compressed copy's text differs"),
        (2, 300_000, "original", "the compressed copy is not smaller"),
    ],
)
def test_compressed_pdf_is_used_only_when_smaller_with_the_same_text(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    gs_pages: int,
    gs_padding: int,
    used: str,
    reason: str,
) -> None:
    monkeypatch.setattr(loader, "compress_pdf", _fake_gs(gs_pages, gs_padding))
    candidate = _candidate(_pdf(tmp_path / "deck.pdf", padding=200_000))
    metrics = loader.Metrics()

    path, size = loader.choose_version(candidate, 1, "gs", tmp_path, metrics)

    [entry] = metrics.compression
    assert (entry["used"], entry["reason"]) == (used, reason)
    assert entry["before_bytes"] == candidate.size
    assert entry["after_bytes"] is not None
    if used == "compressed":
        assert (path, size) == (tmp_path / path.name, entry["after_bytes"])
        assert size < candidate.size
    else:
        assert (path, size) == (candidate.planned.path, candidate.size)


def test_text_check_keeps_word_boundaries(tmp_path: Path) -> None:
    import pymupdf

    def one_page(name: str, text: str) -> Path:
        doc = pymupdf.open()  # type: ignore[no-untyped-call]
        doc.new_page().insert_text((72, 90), text)
        doc.save(str(tmp_path / name))  # type: ignore[no-untyped-call]
        return tmp_path / name

    original = loader.page_texts(one_page("a.pdf", "net income"))
    assert loader.page_texts(one_page("b.pdf", "net   income")) == original
    assert loader.page_texts(one_page("c.pdf", "netincome")) != original


def test_small_pdf_and_missing_ghostscript_keep_the_original(tmp_path: Path) -> None:
    candidate = _candidate(_pdf(tmp_path / "deck.pdf", padding=1000))
    metrics = loader.Metrics()

    kept = loader.choose_version(candidate, candidate.size, "gs", tmp_path, metrics)
    assert kept == (candidate.planned.path, candidate.size)
    assert metrics.compression == []

    kept = loader.choose_version(candidate, 1, None, tmp_path, metrics)
    assert kept == (candidate.planned.path, candidate.size)
    assert metrics.compression[0]["reason"] == "Ghostscript (gs) not found"


def test_dry_run_compresses_and_reports_bytes_saved(
    tmp_path: Path, drive: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    # Two generated PDFs can differ by a few bytes, so compare with the sizes actually written.
    compressed_sizes: list[int] = []

    def fake_gs(source: Path, target: Path, ghostscript: str) -> None:
        compressed_sizes.append(_pdf(target).stat().st_size)

    monkeypatch.setattr(loader, "compress_pdf", fake_gs)
    monkeypatch.setattr(loader.shutil, "which", lambda name: "/usr/bin/gs")
    deck = _pdf(drive / "Member Assets 2026/Resources/deck.pdf", padding=3 * 1024 * 1024)
    tab = _tab(
        tmp_path / "Member.csv",
        [_row("Member Assets 2026 / Resources", "deck.pdf", "PDF", "Member")],
    )
    out_json = tmp_path / "metrics.json"

    args = _args(
        tmp_path, drive, tab, "--dry-run", "--compress-pdf-over", "1", "--json", str(out_json)
    )
    assert loader.run(args, env={}, transport=NoNetwork()) == 0

    report = json.loads(out_json.read_text())
    assert report["dry_run"] is True
    assert report["http_requests"] == 0
    assert report["bytes_saved_by_compression"] == deck.stat().st_size - compressed_sizes[0]
    assert report["bytes_without_compression_and_dedupe"] == (
        report["bytes_stored"] + report["bytes_saved_by_compression"]
    )
    assert "saved by compression" in capsys.readouterr().out


def test_file_still_over_20_mb_is_a_problem(
    tmp_path: Path, drive: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loader, "MAX_FILE_BYTES", 10)
    tab = _tab(
        tmp_path / "Files.csv", [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    )

    assert loader.run(_args(tmp_path, drive, tab, "--dry-run"), env={}, transport=NoNetwork()) == 0

    results = next((tmp_path / "out").glob("results-*.csv")).read_text(encoding="utf-8")
    assert "over 20 MB" in results


def test_identical_content_loads_once_per_level(tmp_path: Path, drive: Path) -> None:
    for name in ("a.pdf", "b.pdf", "c.pdf"):
        _file(drive, f"Member Assets 2026/Resources/{name}", b"same bytes")
    tab = _tab(
        tmp_path / "Files.csv",
        [
            _row("Member Assets 2026 / Resources", "a.pdf", "PDF", "EBMB"),
            _row("Member Assets 2026 / Resources", "b.pdf", "PDF", "EBMB"),
            _row("Member Assets 2026 / Resources", "c.pdf", "PDF", "Member"),
        ],
    )
    transport = FakeTransport()
    out_json = tmp_path / "metrics.json"

    args = _args(tmp_path, drive, tab, "--owner", OWNER, "--json", str(out_json))
    assert loader.run(args, env=ENV, transport=transport) == 0

    assert sorted((i["name"], i["access_level"]) for i in transport.inserts()) == [
        ("a.pdf", "ebmb"),
        ("c.pdf", "member"),
    ]
    results = next((tmp_path / "out").glob("results-*.csv")).read_text(encoding="utf-8")
    assert "duplicate of Member Assets 2026/Resources/a.pdf" in results
    assert json.loads(out_json.read_text())["bytes_saved_by_dedupe"] == len(b"same bytes")


def test_sample_covers_both_levels_every_type_and_the_largest_files(tmp_path: Path) -> None:
    candidates = []
    for index in range(30):
        level = "member" if index == 29 else "ebmb"
        suffix = {0: ".docx", 1: ".xlsx"}.get(index % 10, ".pdf")
        path = tmp_path / f"f{index}{suffix}"
        path.write_bytes(b"x" * (index + 1))
        candidates.append(_candidate(path, level))

    sample = loader.choose_sample(candidates, 6)

    assert len(sample) == len(set(sample)) == 6
    assert {c.planned.access_level for c in sample} == {"ebmb", "member"}
    assert {c.planned.file_type for c in sample} == {"pdf", "docx", "xlsx"}
    largest = sorted(candidates, key=lambda c: c.size)[-1]
    assert largest in sample
    assert min(c.size for c in sample) < 20  # a middle-sized file is in too, not only the largest
    assert loader.choose_sample(candidates[:3], 10) == candidates[:3]


def test_sample_smaller_than_the_levels_and_types_returns_that_many(tmp_path: Path) -> None:
    candidates = []
    for index, (suffix, level) in enumerate(
        [(".pdf", "ebmb"), (".docx", "member"), (".xlsx", "ebmb")]
    ):
        path = tmp_path / f"f{index}{suffix}"
        path.write_bytes(b"x" * (index + 1))
        candidates.append(_candidate(path, level))
    candidates.append(_candidate(_file(tmp_path, "f3.pdf", b"x" * 9)))

    for count in (1, 2, 3):
        assert len(loader.choose_sample(candidates, count)) == count


def test_rerun_with_tabs_in_another_order_does_not_store_a_copy_again(
    tmp_path: Path, drive: Path
) -> None:
    for name in ("a.pdf", "b.pdf"):
        _file(drive, f"Member Assets 2026/Resources/{name}", b"same bytes")
    first = _tab(
        tmp_path / "Files.csv", [_row("Member Assets 2026 / Resources", "a.pdf", "PDF", "EBMB")]
    )
    second = _tab(
        tmp_path / "Member.csv", [_row("Member Assets 2026 / Resources", "b.pdf", "PDF", "EBMB")]
    )
    options = ["--drive", str(drive), "--out-dir", str(tmp_path / "out"), "--owner", OWNER]
    assert loader.run([str(first), str(second), *options], env=ENV, transport=FakeTransport()) == 0

    rerun = FakeTransport()
    assert loader.run([str(second), str(first), *options], env=ENV, transport=rerun) == 0

    assert rerun.inserts() == []
    assert rerun.methods("/storage/v1/object/") == []


def test_concurrent_run_loads_every_file_and_counts_requests(tmp_path: Path, drive: Path) -> None:
    rows = []
    for index in range(12):
        _file(drive, f"Member Assets 2026/Resources/f{index}.docx")
        rows.append(_row("Member Assets 2026 / Resources", f"f{index}.docx", "DOCX", "Member"))
    tab = _tab(tmp_path / "Member.csv", rows)
    transport = FakeTransport()
    out_json = tmp_path / "metrics.json"
    args = _args(
        tmp_path, drive, tab, "--owner", OWNER, "--concurrency", "4", "--json", str(out_json)
    )

    assert loader.run(args, env=ENV, transport=transport) == 0

    report = json.loads(out_json.read_text())
    assert report["files_uploaded"] == 12
    assert report["http_requests"] == len(transport.calls) == 2 + 12 * 2
    assert set(report["upload_latency_seconds"]) == {"p50", "p95", "max"}
    manifest = next((tmp_path / "out").glob("manifest-*.json"))
    assert len(json.loads(manifest.read_text())["files"]) == 12


def test_undo_deletes_the_objects_and_rows_a_run_created(tmp_path: Path, drive: Path) -> None:
    tab = _tab(
        tmp_path / "Files.csv",
        [
            _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
            _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB", year="2026.0"),
        ],
    )
    manifest = tmp_path / "sample.json"
    args = _args(tmp_path, drive, tab, "--owner", OWNER, "--manifest", str(manifest))
    first = FakeTransport()
    assert loader.run(args, env=ENV, transport=first) == 0
    ids = sorted(i["id"] for i in first.inserts())
    paths = sorted(i["storage_path"] for i in first.inserts())

    assert loader.run(["--undo", str(manifest), "--dry-run"], env={}, transport=NoNetwork()) == 0
    assert loader.run(["--undo", str(manifest)], env={}, transport=NoNetwork()) == 2

    undo = FakeTransport()
    assert loader.run(["--undo", str(manifest)], env=ENV, transport=undo) == 0

    [(_, _, _, objects)] = [c for c in undo.calls if c[0] == "DELETE" and "/storage/" in c[1]]
    assert sorted(json.loads(objects or b"{}")["prefixes"]) == paths
    [rows_url] = [c[1] for c in undo.calls if c[0] == "DELETE" and "/rest/v1/documents" in c[1]]
    assert sorted(rows_url.split("id=in.(")[1].rstrip(")").split(",")) == ids
    assert json.loads(manifest.read_text())["files"] == []


def test_undo_of_a_missing_manifest_fails(tmp_path: Path) -> None:
    missing = str(tmp_path / "typo.json")
    assert loader.run(["--undo", missing], env=ENV, transport=NoNetwork()) == 2


class FlakyUploads:
    """Each upload answers from a script: an exception to raise or a (status, body) pair."""

    def __init__(self, *answers: Exception | tuple[int, Any]) -> None:
        self.answers = list(answers)
        self.uploads = 0

    def __call__(
        self, method: str, url: str, headers: dict[str, str], content: bytes | None
    ) -> tuple[int, Any]:
        self.uploads += 1
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def _supabase(transport: FlakyUploads) -> Any:
    client = loader.Supabase(ENV["SUPABASE_URL"], ENV["SUPABASE_SECRET_KEY"], transport)
    client._sleep = lambda seconds: None
    return client


def test_upload_retries_a_dropped_connection() -> None:
    transport = FlakyUploads(loader.LoadError("Connection reset by peer"), (200, {}))
    _supabase(transport).upload("id/a.pdf", b"%PDF", "pdf")
    assert transport.uploads == 2


def test_upload_accepts_duplicate_when_the_reset_attempt_stored_it() -> None:
    transport = FlakyUploads(
        loader.LoadError("Connection reset by peer"), (400, {"statusCode": "409"})
    )
    _supabase(transport).upload("id/a.pdf", b"%PDF", "pdf")
    assert transport.uploads == 2


def test_upload_gives_up_after_three_attempts() -> None:
    transport = FlakyUploads(*(loader.LoadError("Connection reset by peer") for _ in range(3)))
    with pytest.raises(loader.LoadError, match="Connection reset"):
        _supabase(transport).upload("id/a.pdf", b"%PDF", "pdf")
    assert transport.uploads == 3


def test_upload_does_not_retry_a_refusal() -> None:
    transport = FlakyUploads((400, {"statusCode": "413", "error": "Payload too large"}))
    with pytest.raises(loader.LoadError, match="413"):
        _supabase(transport).upload("id/a.pdf", b"%PDF", "pdf")
    assert transport.uploads == 1


def test_a_first_attempt_duplicate_is_still_an_error() -> None:
    transport = FlakyUploads((400, {"statusCode": "409", "error": "Duplicate"}))
    with pytest.raises(loader.LoadError, match="409"):
        _supabase(transport).upload("id/a.pdf", b"%PDF", "pdf")


def test_notes_are_not_files_but_a_partial_file_still_requires_a_level(
    tmp_path: Path, drive: Path
) -> None:
    tab = tmp_path / "Social content.csv"
    tab.write_text(
        "Folder path,Name,Type,Level,Note\n"
        "Executive Board / Budget,budget.xlsx,XLSX,EBMB,\n"
        ",,,,an operator note\n"
        ",,,,\n"
    )
    args = _args(tmp_path, drive, tab, "--owner", OWNER)
    client = FakeTransport()
    assert loader.run(args, env=ENV, transport=client) == 0
    assert len(client.inserts()) == 1
    with tab.open("a") as handle:
        handle.write(",another.docx,,,needs review\n")
    assert loader.run(args, env=ENV, transport=NoNetwork()) == 2


def test_drive_can_be_the_downloaded_folder_itself(tmp_path: Path, drive: Path) -> None:
    rows = [_row("Member Assets 2026 / Resources", "Học phí.pdf", "PDF", "Member")]
    plan = _plan(tmp_path, drive / "Member Assets 2026", rows)
    assert len(plan.loadable) == 1


def test_retrying_a_sample_does_not_select_more_files(tmp_path: Path, drive: Path) -> None:
    rows = [
        _row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB"),
        _row("Executive Board / Plans", "plan.docx", "DOCX", "EBMB"),
    ]
    args = _args(
        tmp_path, drive, _tab(tmp_path / "Files.csv", rows), "--owner", OWNER, "--sample", "1"
    )
    first, retry = FakeTransport(), FakeTransport()
    assert loader.run(args, env=ENV, transport=first) == 0
    assert len(first.inserts()) == 1
    assert loader.run(args, env=ENV, transport=retry) == 0
    assert retry.inserts() == []


def test_oversize_copies_are_not_savings(
    tmp_path: Path, drive: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(loader, "MAX_FILE_BYTES", 1)
    rows = []
    for name in ("a.csv", "b.csv"):
        _file(drive, name, b"same")
        rows.append(_row("", name, "CSV", "Member"))
    metrics = tmp_path / "metrics.json"
    args = _args(
        tmp_path, drive, _tab(tmp_path / "Member.csv", rows), "--dry-run", "--json", str(metrics)
    )
    assert loader.run(args, env={}, transport=NoNetwork()) == 0
    report = json.loads(metrics.read_text())
    assert report["bytes_saved_by_dedupe"] == 0
    assert report["files_over_20_mb"] == 2


def test_manifest_ignores_trailing_slash_on_undo(tmp_path: Path, drive: Path) -> None:
    rows = [_row("Executive Board / Budget", "budget.xlsx", "XLSX", "EBMB")]
    manifest = str(tmp_path / "sample.json")
    args = _args(
        tmp_path,
        drive,
        _tab(tmp_path / "Files.csv", rows),
        "--owner",
        OWNER,
        "--manifest",
        manifest,
    )
    assert loader.run(args, env=ENV, transport=FakeTransport()) == 0
    client = FakeTransport()
    env = {**ENV, "SUPABASE_URL": ENV["SUPABASE_URL"] + "/"}
    assert loader.run(["--undo", manifest], env=env, transport=client) == 0
    assert client.methods("/storage/v1/object/") == ["DELETE"]


def test_each_run_keeps_its_own_results(
    tmp_path: Path, drive: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = loader.datetime.now(loader.UTC)

    class Clock:
        @staticmethod
        def now(zone: object) -> Any:
            return now

    monkeypatch.setattr(loader, "datetime", Clock)
    for name in ("lost1.pdf", "lost2.pdf"):
        tab = _tab(tmp_path / "Files.csv", [_row("", name, "PDF", "EBMB")])
        assert loader.run(_args(tmp_path, drive, tab, "--dry-run"), env={}) == 0
    assert len(list((tmp_path / "out").glob("results-*.csv"))) == 2
