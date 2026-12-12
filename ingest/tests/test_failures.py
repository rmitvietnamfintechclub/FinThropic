"""Tests for issue #77: one broken file becomes failed and the batch continues."""

from __future__ import annotations

import logging
import zipfile
from pathlib import Path

import pytest

import pipeline
import steps.parse as parse_module
from models.chunk import Context
from pipeline import run_batch
from repositories.documents import FakeDocumentWriter, RepositoryError
from steps.parse import (
    CorruptFile,
    PasswordProtected,
    UnsupportedFileTypeError,
    parse_any,
)
from tests.pdf_factory import text_pdf

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "public"
_OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


class _NoEmbedStep:
    name = "embed"

    def run(self, ctx: Context) -> Context:
        for chunk in ctx.chunks:
            chunk.embedding = [0.0]
        return ctx


@pytest.fixture(autouse=True)
def paid_key(monkeypatch: pytest.MonkeyPatch) -> None:
    # run_batch stops before any file without the paid key (#141).
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")


@pytest.fixture
def no_embedding(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pipeline, "EmbedStep", _NoEmbedStep)


class _FailingMarkWriter(FakeDocumentWriter):
    def mark_failed(self, document_id: str, error: str) -> None:
        raise RepositoryError("supabase down")


class _FailingProgressWriter(FakeDocumentWriter):
    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None:
        raise RepositoryError("supabase down")


def _write(tmp_path: Path, name: str, data: bytes) -> str:
    path = tmp_path / name
    path.write_bytes(data)
    return str(path)


def _zip_not_docx(tmp_path: Path) -> str:
    path = tmp_path / "zip.docx"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("hello.txt", "not an office file")
    return str(path)


def test_a_garbage_docx_is_a_corrupt_file(tmp_path: Path) -> None:
    path = _write(tmp_path, "garbage.docx", b"not a docx at all")
    with pytest.raises(CorruptFile, match="not a valid DOCX"):
        parse_any(path)


def test_an_ole_docx_is_password_protected(tmp_path: Path) -> None:
    path = _write(tmp_path, "protected.docx", _OLE + b"\x00" * 2048)
    with pytest.raises(PasswordProtected, match="password protected"):
        parse_any(path)


def test_a_doc_renamed_docx_names_the_old_format(tmp_path: Path) -> None:
    path = _write(tmp_path, "legacy.docx", _OLE + b"\x00" * 2048)
    with pytest.raises(PasswordProtected, match="password protected or in an old Office format"):
        parse_any(path)


def test_an_ole_xlsx_is_password_protected(tmp_path: Path) -> None:
    path = _write(tmp_path, "protected.xlsx", _OLE + b"\x00" * 2048)
    with pytest.raises(PasswordProtected, match="password protected"):
        parse_any(path)


def test_a_garbage_xlsx_is_a_corrupt_file(tmp_path: Path) -> None:
    path = _write(tmp_path, "garbage.xlsx", b"not a workbook")
    with pytest.raises(CorruptFile, match="not a valid XLSX"):
        parse_any(path)


def test_a_zip_that_is_not_a_docx_does_not_leak_key_error(tmp_path: Path) -> None:
    path = _zip_not_docx(tmp_path)
    with pytest.raises(CorruptFile, match="not a valid DOCX"):
        parse_any(path)


def test_an_empty_csv_is_a_corrupt_file(tmp_path: Path) -> None:
    path = _write(tmp_path, "empty.csv", b"")
    with pytest.raises(CorruptFile, match="the file is empty"):
        parse_any(path)


def test_a_csv_that_is_not_utf8_is_a_corrupt_file(tmp_path: Path) -> None:
    path = _write(tmp_path, "bad.csv", b"Event,Date\n\xff\xfe broken\n")
    with pytest.raises(CorruptFile, match="not valid UTF-8"):
        parse_any(path)


def test_a_legacy_doc_is_unsupported(tmp_path: Path) -> None:
    path = _write(tmp_path, "legacy.doc", _OLE + b" legacy word")
    with pytest.raises(UnsupportedFileTypeError, match=r"unsupported file type: \.doc"):
        parse_any(path)


def test_batch_continues_past_a_bad_file(tmp_path: Path, no_embedding: None) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    fake = FakeDocumentWriter()
    result = run_batch(
        [
            ("good", good),
            ("corrupt", str(FIXTURES / "corrupt.docx")),
            ("protected", str(FIXTURES / "protected.xlsx")),
        ],
        writer=fake,
    )
    assert result.done == 1
    assert result.failed == 2
    assert [item.status for item in result.items] == ["ready", "failed", "failed"]
    assert fake.calls.count("save_result") == 1
    assert fake.failures == [
        ("corrupt", "the file is not a valid DOCX"),
        ("protected", "the file is password protected or in an old Office format"),
    ]
    assert fake.saved[0][0] == "good"
    assert fake.saved[0][1]


def test_a_bad_file_first_does_not_block_a_good_one(tmp_path: Path, no_embedding: None) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    fake = FakeDocumentWriter()
    result = run_batch(
        [("corrupt", str(FIXTURES / "corrupt.docx")), ("good", good)],
        writer=fake,
    )
    assert result.done == 1
    assert result.items[1].status == "ready"


def test_a_file_with_no_chunks_is_counted_as_failed(tmp_path: Path, no_embedding: None) -> None:
    """A header-only CSV parses without error but produces no chunks.

    StoreStep already records "no chunk produced"; the batch count must agree with
    that row instead of calling it ready, and must not write the failure twice.
    """
    path = _write(tmp_path, "header_only.csv", b"Event,Date\n")
    fake = FakeDocumentWriter()
    result = run_batch([("empty-body", path)], writer=fake)
    assert result.done == 0
    assert result.failed == 1
    assert result.items[0].status == "failed"
    assert result.items[0].error == "no chunk produced"
    assert fake.failures == [("empty-body", "no chunk produced")]


def test_errors_are_short_sentences_not_stack_traces(tmp_path: Path, no_embedding: None) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    fake = FakeDocumentWriter()
    result = run_batch(
        [
            ("good", good),
            ("corrupt", str(FIXTURES / "corrupt.docx")),
            ("protected", str(FIXTURES / "protected.xlsx")),
        ],
        writer=fake,
    )
    errors: list[str] = []
    for item in result.items:
        if item.error is not None:
            errors.append(item.error)
    assert errors
    for error in errors:
        assert len(error.splitlines()) == 1
        assert "Traceback" not in error
        assert "Error:" not in error
        assert "\\" not in error
        assert len(error) <= 80


def test_unexpected_failure_still_counts_as_failed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def explode(path: str) -> list[object]:
        raise ValueError("boom")

    monkeypatch.setattr(parse_module, "parse_any", explode)
    fake = FakeDocumentWriter()
    result = run_batch([("doc", str(tmp_path / "x.pdf"))], writer=fake)
    assert result.done == 0
    assert result.failed == 1
    assert result.items[0].error == "the file could not be read"
    assert fake.failures == [("doc", "the file could not be read")]


def test_a_failing_mark_failed_does_not_stop_the_batch(tmp_path: Path, no_embedding: None) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    writer = _FailingMarkWriter()
    result = run_batch(
        [("bad", str(tmp_path / "missing.docx")), ("good", good)],
        writer=writer,
    )
    assert [item.status for item in result.items] == ["failed", "ready"]
    assert result.done == 1
    assert result.failed == 1
    assert writer.saved[0][0] == "good"


def test_a_failing_progress_write_still_returns_the_result(
    tmp_path: Path, no_embedding: None
) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    writer = _FailingProgressWriter()
    result = run_batch([("good", good)], writer=writer, batch_id="b1")
    assert result.done == 1
    assert result.failed == 0
    assert writer.saved[0][0] == "good"


def test_a_wrapped_parser_cause_is_logged(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    path = _zip_not_docx(tmp_path)
    writer = FakeDocumentWriter()
    with caplog.at_level(logging.WARNING):
        result = run_batch([("bad", path)], writer=writer)
    assert result.items[0].error == "the file is not a valid DOCX"
    assert "KeyError" in caplog.text


def test_batch_counts_are_recorded(tmp_path: Path, no_embedding: None) -> None:
    good = text_pdf(str(tmp_path / "good.pdf"))
    fake = FakeDocumentWriter()
    run_batch(
        [
            ("good", good),
            ("corrupt", str(FIXTURES / "corrupt.docx")),
            ("protected", str(FIXTURES / "protected.xlsx")),
        ],
        writer=fake,
        batch_id="b1",
    )
    assert fake.batch_progress == [("b1", 1, 2)]
