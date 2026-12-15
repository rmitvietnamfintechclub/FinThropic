"""Tests for issue #81: skip unchanged files by content hash and lock against double runs."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

import pipeline
from ai.embedder import FakeEmbedder
from config import PIPELINE_VERSION, PROCESSING_LOCK_TIMEOUT_SECONDS
from models.chunk import Chunk, Context
from pipeline import run, run_batch
from repositories.documents import (
    DocumentState,
    FakeDocumentWriter,
    LockAttempt,
    RepositoryError,
    SupabaseDocumentWriter,
)
from steps.base import Step
from steps.chunk import ChunkStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.parse import ParseStep
from steps.store import STORE_FAILED_ERROR, StoreStep, sha256_file
from tests.pdf_factory import text_pdf


class _CountingEmbedder(FakeEmbedder):
    def __init__(self, model: str = "fake-embedder") -> None:
        self.model = model
        self.calls = 0

    def embed(self, texts: list[str], task: str) -> list[list[float]]:
        self.calls += 1
        return super().embed(texts, task)


def _steps(embedder: _CountingEmbedder, writer: FakeDocumentWriter) -> list[Step]:
    return [ParseStep(), ChunkStep(), EnrichStep(), EmbedStep(embedder), StoreStep(writer)]


def test_second_run_skips_unchanged_file_with_zero_embedding_calls(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter()

    first = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    assert first.skipped is None
    assert embedder.calls == 1
    assert writer.states["doc-1"].status == "ready"
    assert writer.states["doc-1"].content_hash == sha256_file(pdf_path)

    with caplog.at_level(logging.INFO, logger="ingest"):
        second = run(
            Context(document_id="doc-1", path=pdf_path),
            _steps(embedder, writer),
            writer,
            embedding_model=embedder.model,
        )

    assert second.skipped == "unchanged"
    assert embedder.calls == 1
    assert writer.calls == ["mark_processing", "save_result"]
    assert "skipped unchanged" in caplog.text
    assert "doc-1" in caplog.text


def test_reindexes_when_file_content_changes(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter()

    run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    old_hash = writer.states["doc-1"].content_hash

    text_pdf(pdf_path, pages=3)
    second = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )

    assert second.skipped is None
    assert embedder.calls == 2
    assert writer.states["doc-1"].content_hash == sha256_file(pdf_path)
    assert writer.states["doc-1"].content_hash != old_hash


def test_reindexes_when_embedding_model_changes(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    writer = FakeDocumentWriter()
    embedder_v1 = _CountingEmbedder(model="google:gemini-embedding-001")
    embedder_v2 = _CountingEmbedder(model="google:gemini-embedding-002")

    run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder_v1, writer),
        writer,
        embedding_model=embedder_v1.model,
    )
    second = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder_v2, writer),
        writer,
        embedding_model=embedder_v2.model,
    )

    assert second.skipped is None
    assert embedder_v1.calls == 1
    assert embedder_v2.calls == 1
    assert writer.states["doc-1"].embedding_model == "google:gemini-embedding-002"


def test_reindexes_when_pipeline_version_changes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter()

    run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    monkeypatch.setattr(pipeline, "PIPELINE_VERSION", "v999")
    second = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )

    assert second.skipped is None
    assert embedder.calls == 2


def test_reindexes_when_previous_status_is_failed(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter()
    writer.states["doc-1"] = DocumentState(
        status="failed",
        content_hash=sha256_file(pdf_path),
        embedding_model=embedder.model,
        pipeline_version=PIPELINE_VERSION,
    )

    out = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    assert out.skipped is None
    assert embedder.calls == 1
    assert writer.states["doc-1"].status == "ready"


def test_second_run_while_processing_exits_without_embedding(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    writer = FakeDocumentWriter(clock=lambda: now)
    writer.states["doc-1"] = DocumentState(status="processing", processing_started_at=now)

    out = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )

    assert out.skipped == "processing"
    assert embedder.calls == 0
    assert writer.states["doc-1"].status == "processing"
    assert writer.calls == ["mark_processing"]


def test_interleaved_double_run_exits_without_embedding(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder_1 = _CountingEmbedder()
    embedder_2 = _CountingEmbedder()
    writer = FakeDocumentWriter()
    second_outcome: list[str | None] = []

    class _TriggerSecondRun:
        name = "trigger"

        def run(self, ctx: Context) -> Context:
            second = run(
                Context(document_id=ctx.document_id, path=ctx.path),
                _steps(embedder_2, writer),
                writer,
                embedding_model=embedder_2.model,
            )
            second_outcome.append(second.skipped)
            return ctx

    steps: list[Step] = [
        ParseStep(),
        _TriggerSecondRun(),
        ChunkStep(),
        EnrichStep(),
        EmbedStep(embedder_1),
        StoreStep(writer),
    ]
    first = run(
        Context(document_id="doc-1", path=pdf_path),
        steps,
        writer,
        embedding_model=embedder_1.model,
    )

    assert first.skipped is None
    assert second_outcome == ["processing"]
    assert embedder_1.calls == 1
    assert embedder_2.calls == 0
    assert writer.states["doc-1"].status == "ready"


def test_unexpected_error_releases_processing_lock_for_next_run(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter()

    class _Explode:
        name = "explode"

        def run(self, ctx: Context) -> Context:
            raise RuntimeError("boom")

    with pytest.raises(RuntimeError, match="boom"):
        run(Context(document_id="doc-1", path=pdf_path), [_Explode()], writer)

    assert writer.states["doc-1"].status == "failed"
    assert writer.failures == [("doc-1", "the file could not be read")]

    retry = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    assert retry.skipped is None
    assert embedder.calls == 1
    assert writer.states["doc-1"].status == "ready"


def test_repository_error_records_store_failure_and_releases_lock(tmp_path: Path) -> None:
    pdf_path = text_pdf(str(tmp_path / "budget.pdf"), pages=2)
    writer = FakeDocumentWriter()

    class _FailStore:
        name = "store"

        def run(self, ctx: Context) -> Context:
            raise RepositoryError("replace_document_chunks failed: HTTP 503")

    with pytest.raises(RepositoryError, match="HTTP 503"):
        run(Context(document_id="doc-1", path=pdf_path), [_FailStore()], writer)

    assert writer.states["doc-1"].status == "failed"
    assert writer.failures == [("doc-1", STORE_FAILED_ERROR)]


def test_supabase_mark_processing_locks_atomically(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    seen: list[tuple[str, str, dict[str, Any], dict[str, str]]] = []
    responses: list[list[dict[str, Any]]] = [
        [{"acquired": True, "reclaimed": False, "previous_lock_age_seconds": None}],
        [{"acquired": False, "reclaimed": False, "previous_lock_age_seconds": None}],
    ]

    def transport(
        method: str, url: str, payload: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        seen.append((method, url, payload, headers))
        return 200, responses.pop(0)

    writer = SupabaseDocumentWriter(transport=transport)
    assert writer.mark_processing("doc-1") == LockAttempt(acquired=True)
    assert writer.mark_processing("doc-1") == LockAttempt(acquired=False)

    method, url, payload, _headers = seen[0]
    assert method == "POST"
    assert url == "https://example.test/rest/v1/rpc/acquire_processing_lock"
    assert payload == {
        "p_document_id": "doc-1",
        "p_stale_after_seconds": PROCESSING_LOCK_TIMEOUT_SECONDS,
    }


def test_supabase_get_document_state_parses_embedded_chunk(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    seen_urls: list[str] = []
    responses: list[list[dict[str, Any]]] = [
        [
            {
                "status": "ready",
                "content_hash": "abc123",
                "chunks": [
                    {
                        "embedding_model": "google:gemini-embedding-001",
                        "pipeline_version": "v3",
                    }
                ],
            }
        ],
        [{"status": "ready", "content_hash": "abc123", "chunks": []}],
        [],
    ]

    def transport(
        method: str, url: str, payload: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        assert method == "GET"
        seen_urls.append(url)
        return 200, responses.pop(0)

    writer = SupabaseDocumentWriter(transport=transport)
    assert writer.get_document_state("doc-1") == DocumentState(
        status="ready",
        content_hash="abc123",
        embedding_model="google:gemini-embedding-001",
        pipeline_version="v3",
    )
    assert writer.get_document_state("doc-2") == DocumentState(
        status="ready",
        content_hash="abc123",
        embedding_model=None,
        pipeline_version=None,
    )
    assert writer.get_document_state("missing") is None
    assert "id=eq.doc-1" in seen_urls[0]
    assert "chunks(embedding_model,pipeline_version)" in seen_urls[0]


def test_supabase_save_result_sends_content_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    payloads: list[dict[str, Any]] = []

    def transport(
        method: str, url: str, payload: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        payloads.append(payload)
        return 204, {}

    writer = SupabaseDocumentWriter(transport=transport)
    chunk = Chunk(
        document_id="doc-1",
        page=1,
        chunk_index=0,
        text="body",
        embedding=[0.1],
        embedding_model="google:gemini-embedding-001",
        pipeline_version=PIPELINE_VERSION,
    )
    writer.save_result("doc-1", [chunk], [], content_hash="deadbeef")
    assert payloads[0]["p_content_hash"] == "deadbeef"


def test_run_batch_counts_unchanged_as_ready_and_locked_as_skipped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")  # unchanged and locked files never embed
    monkeypatch.delenv("AI_EMBEDDING_MODEL", raising=False)
    unchanged_pdf = text_pdf(str(tmp_path / "unchanged.pdf"), pages=1)
    busy_pdf = text_pdf(str(tmp_path / "busy.pdf"), pages=1)

    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    writer = FakeDocumentWriter(clock=lambda: now)
    writer.states["doc-ready"] = DocumentState(
        status="ready",
        content_hash=sha256_file(unchanged_pdf),
        embedding_model="google:gemini-embedding-001",
        pipeline_version=PIPELINE_VERSION,
    )
    writer.states["doc-busy"] = DocumentState(status="processing", processing_started_at=now)

    result = run_batch(
        [("doc-ready", unchanged_pdf), ("doc-busy", busy_pdf)],
        writer=writer,
        batch_id="b1",
    )

    assert [item.status for item in result.items] == ["ready", "skipped"]
    assert result.done == 1
    assert result.failed == 0
    assert writer.batch_progress == [("b1", 1, 0)]
