"""Tests for issue #300: release documents stuck in processing after a crash."""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from ai.embedder import FakeEmbedder
from config import PROCESSING_LOCK_TIMEOUT_SECONDS, processing_lock_timeout_seconds
from models.chunk import Context
from pipeline import run, run_batch
from repositories.documents import (
    DocumentState,
    FakeDocumentWriter,
    LockAttempt,
    SupabaseDocumentWriter,
)
from steps.base import Step
from steps.chunk import ChunkStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.parse import ParseStep
from steps.store import StoreStep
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


def test_lock_timeout_config_defaults_to_30_minutes_and_validates_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("PROCESSING_LOCK_TIMEOUT_SECONDS", raising=False)
    assert PROCESSING_LOCK_TIMEOUT_SECONDS == 1800
    assert processing_lock_timeout_seconds() == 1800

    monkeypatch.setenv("PROCESSING_LOCK_TIMEOUT_SECONDS", "600")
    assert processing_lock_timeout_seconds() == 600

    for bad in ["0", "-10", "thirty", "12.5"]:
        monkeypatch.setenv("PROCESSING_LOCK_TIMEOUT_SECONDS", bad)
        with pytest.raises(ValueError, match="PROCESSING_LOCK_TIMEOUT_SECONDS"):
            processing_lock_timeout_seconds()


def test_stale_lock_older_than_limit_is_reclaimed_logged_and_processed(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    pdf_path = text_pdf(str(tmp_path / "stuck.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter(clock=lambda: now)
    writer.states["doc-stuck"] = DocumentState(
        status="processing",
        processing_started_at=now - timedelta(minutes=35),
    )

    with caplog.at_level(logging.WARNING, logger="ingest"):
        out = run(
            Context(document_id="doc-stuck", path=pdf_path),
            _steps(embedder, writer),
            writer,
            embedding_model=embedder.model,
        )

    assert out.skipped is None
    assert embedder.calls == 1
    assert writer.states["doc-stuck"].status == "ready"
    assert writer.states["doc-stuck"].processing_started_at is None
    assert "reclaimed stale processing lock" in caplog.text
    assert "doc-stuck" in caplog.text
    assert "2100" in caplog.text


def test_active_lock_younger_than_limit_is_still_skipped(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    pdf_path = text_pdf(str(tmp_path / "busy.pdf"), pages=2)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter(clock=lambda: now)
    started_at = now - timedelta(minutes=29)
    writer.states["doc-busy"] = DocumentState(
        status="processing",
        processing_started_at=started_at,
    )

    with caplog.at_level(logging.WARNING, logger="ingest"):
        out = run(
            Context(document_id="doc-busy", path=pdf_path),
            _steps(embedder, writer),
            writer,
            embedding_model=embedder.model,
        )

    assert out.skipped == "processing"
    assert embedder.calls == 0
    assert writer.states["doc-busy"].status == "processing"
    assert writer.states["doc-busy"].processing_started_at == started_at
    assert "reclaimed" not in caplog.text


def test_legacy_processing_row_without_timestamp_is_reclaimed_with_unknown_age(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    pdf_path = text_pdf(str(tmp_path / "legacy.pdf"), pages=1)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter(clock=lambda: now)
    writer.states["doc-legacy"] = DocumentState(status="processing", processing_started_at=None)

    with caplog.at_level(logging.WARNING, logger="ingest"):
        out = run(
            Context(document_id="doc-legacy", path=pdf_path),
            _steps(embedder, writer),
            writer,
            embedding_model=embedder.model,
        )

    assert out.skipped is None
    assert embedder.calls == 1
    assert writer.states["doc-legacy"].status == "ready"
    assert "doc-legacy" in caplog.text
    assert "age_seconds=unknown" in caplog.text


def test_two_concurrent_runs_seeing_same_dead_lock_only_one_takes_it(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    pdf_path = text_pdf(str(tmp_path / "race.pdf"), pages=2)
    before = threading.Barrier(2, timeout=5)
    after = threading.Barrier(2, timeout=5)

    class _BarrierWriter(FakeDocumentWriter):
        def mark_processing(
            self,
            document_id: str,
            stale_after_seconds: int = PROCESSING_LOCK_TIMEOUT_SECONDS,
        ) -> LockAttempt:
            # Both threads try for the lock at the same instant (before), and neither goes on until
            # both have tried (after). Without the second barrier the winner could finish the whole
            # run and save "ready" before the other thread tried, and then the other thread would
            # take the lock too (#369).
            before.wait()
            attempt = super().mark_processing(document_id, stale_after_seconds=stale_after_seconds)
            after.wait()
            return attempt

    writer = _BarrierWriter(clock=lambda: now)
    writer.states["doc-race"] = DocumentState(
        status="processing",
        processing_started_at=now - timedelta(minutes=45),
    )

    embedder_a = _CountingEmbedder()
    embedder_b = _CountingEmbedder()
    outcomes: list[str | None] = []
    errors: list[BaseException] = []
    outcomes_lock = threading.Lock()

    def worker(embedder: _CountingEmbedder) -> None:
        try:
            ctx = run(
                Context(document_id="doc-race", path=pdf_path),
                _steps(embedder, writer),
                writer,
                embedding_model=embedder.model,
            )
            with outcomes_lock:
                outcomes.append(ctx.skipped)
        except BaseException as exc:  # noqa: BLE001
            with outcomes_lock:
                errors.append(exc)

    with caplog.at_level(logging.WARNING, logger="ingest"):
        t1 = threading.Thread(target=worker, args=(embedder_a,))
        t2 = threading.Thread(target=worker, args=(embedder_b,))
        t1.start()
        t2.start()
        t1.join(timeout=10)
        t2.join(timeout=10)

    assert errors == []
    assert sorted(outcomes, key=lambda item: "" if item is None else item) == [None, "processing"]
    assert embedder_a.calls + embedder_b.calls == 1
    assert writer.states["doc-race"].status == "ready"
    reclaim_logs = [
        rec for rec in caplog.records if "reclaimed stale processing lock" in rec.message
    ]
    assert len(reclaim_logs) == 1


def test_supabase_mark_processing_calls_acquire_rpc_and_clears_timestamp_on_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://example.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    seen: list[tuple[str, str, dict[str, Any]]] = []
    responses: list[Any] = [
        [{"acquired": True, "reclaimed": False, "previous_lock_age_seconds": None}],
        [{"acquired": False, "reclaimed": False, "previous_lock_age_seconds": None}],
        [{"acquired": True, "reclaimed": True, "previous_lock_age_seconds": 2100}],
        {},
    ]

    def transport(
        method: str, url: str, payload: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        seen.append((method, url, payload))
        return 200, responses.pop(0)

    writer = SupabaseDocumentWriter(transport=transport)
    assert writer.mark_processing("doc-1", stale_after_seconds=1800) == LockAttempt(
        acquired=True, reclaimed=False, previous_lock_age_seconds=None
    )
    assert writer.mark_processing("doc-1", stale_after_seconds=1800) == LockAttempt(
        acquired=False, reclaimed=False, previous_lock_age_seconds=None
    )
    assert writer.mark_processing("doc-1", stale_after_seconds=1800) == LockAttempt(
        acquired=True, reclaimed=True, previous_lock_age_seconds=2100
    )

    writer.mark_failed("doc-1", "boom")

    assert seen[0] == (
        "POST",
        "https://example.test/rest/v1/rpc/acquire_processing_lock",
        {"p_document_id": "doc-1", "p_stale_after_seconds": 1800},
    )
    assert seen[3] == (
        "PATCH",
        "https://example.test/rest/v1/documents?id=eq.doc-1",
        {"status": "failed", "error": "boom", "processing_started_at": None},
    )

    with pytest.raises(ValueError, match="stale_after_seconds"):
        writer.mark_processing("doc-1", stale_after_seconds=0)


def test_env_override_controls_reclaim_boundary_and_failure_clears_lock_timestamp(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PROCESSING_LOCK_TIMEOUT_SECONDS", "60")
    now = datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC)
    pdf_path = text_pdf(str(tmp_path / "boundary.pdf"), pages=1)
    embedder = _CountingEmbedder()
    writer = FakeDocumentWriter(clock=lambda: now)

    # 59 seconds old with 60s limit -> still active, skipped.
    writer.states["doc-1"] = DocumentState(
        status="processing",
        processing_started_at=now - timedelta(seconds=59),
    )
    skipped = run(
        Context(document_id="doc-1", path=pdf_path),
        _steps(embedder, writer),
        writer,
        embedding_model=embedder.model,
    )
    assert skipped.skipped == "processing"
    assert embedder.calls == 0

    # Exactly 60 seconds old -> reclaimed; if step fails, mark_failed clears processing_started_at.
    writer.states["doc-1"] = DocumentState(
        status="processing",
        processing_started_at=now - timedelta(seconds=60),
    )

    class _Boom:
        name = "boom"

        def run(self, ctx: Context) -> Context:
            raise RuntimeError("crash")

    with pytest.raises(RuntimeError, match="crash"):
        run(Context(document_id="doc-1", path=pdf_path), [_Boom()], writer)

    assert writer.states["doc-1"].status == "failed"
    assert writer.states["doc-1"].processing_started_at is None


def test_run_batch_fails_loudly_on_invalid_lock_timeout_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PROCESSING_LOCK_TIMEOUT_SECONDS", "not-a-number")
    pdf_path = text_pdf(str(tmp_path / "doc.pdf"), pages=1)
    writer = FakeDocumentWriter()

    with pytest.raises(ValueError, match="PROCESSING_LOCK_TIMEOUT_SECONDS"):
        run_batch([("doc-1", pdf_path)], writer=writer, batch_id="b1")

    assert writer.calls == []
    assert writer.batch_progress == []
