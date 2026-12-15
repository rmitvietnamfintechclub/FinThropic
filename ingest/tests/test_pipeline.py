from pathlib import Path
from typing import Any

import pytest

import pipeline
from ai.embedder import GeminiEmbedder
from config import EMBEDDING_DIMENSIONS
from models.chunk import Context
from pipeline import default_steps, run, run_batch
from repositories.documents import FakeDocumentWriter, NullDocumentWriter, RepositoryError
from tests.pdf_factory import text_pdf

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "public"


class Recorder:
    def __init__(self, name: str, log: list[str]) -> None:
        self.name, self._log = name, log

    def run(self, ctx: Context) -> Context:
        self._log.append(self.name)
        return ctx


def test_default_pipeline_has_the_six_steps_in_order() -> None:
    assert [s.name for s in default_steps()] == [
        "parse",
        "chunk",
        "dedupe",
        "enrich",
        "embed",
        "store",
    ]


def test_runner_calls_steps_in_order_and_returns_the_context() -> None:
    log: list[str] = []
    ctx = Context(document_id="d1", path="x.pdf")
    out = run(ctx, [Recorder("a", log), Recorder("b", log)], writer=NullDocumentWriter())
    assert log == ["a", "b"]
    assert out.document_id == "d1"


def test_an_empty_step_list_runs_nothing() -> None:
    ctx = Context(document_id="d2", path="y.pdf")
    assert run(ctx, [], writer=NullDocumentWriter()) is ctx


def test_a_dead_supabase_url_fails_before_any_step(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    log: list[str] = []
    ctx = Context(document_id="d3", path="z.pdf")
    with pytest.raises(RepositoryError, match="SUPABASE_URL"):
        run(ctx, [Recorder("a", log)])
    assert log == []


class _NoEmbed:
    name = "embed"

    def run(self, ctx: Context) -> Context:
        return ctx


def test_run_batch_continues_past_a_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pipeline, "EmbedStep", _NoEmbed)
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    fake = FakeDocumentWriter()
    result = run_batch(
        [
            ("bad", str(FIXTURES / "corrupt.docx")),
            ("good", text_pdf(str(tmp_path / "good.pdf"))),
        ],
        writer=fake,
    )
    assert result.done == 1
    assert result.failed == 1


def test_run_batch_shares_daily_quota_and_continues_smaller_files(tmp_path: Path) -> None:
    now = [0.0]
    calls: list[int] = []

    def sleep(seconds: float) -> None:
        now[0] += seconds

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        count = len(payload["requests"])
        calls.append(count)
        body: dict[str, Any] = {
            "embeddings": [{"values": [1.0] * EMBEDDING_DIMENSIONS} for _ in range(count)]
        }
        return 200, body

    small_1 = text_pdf(str(tmp_path / "small1.pdf"), pages=1)
    large = text_pdf(str(tmp_path / "large.pdf"), pages=5)
    small_2 = text_pdf(str(tmp_path / "small2.pdf"), pages=1)

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=lambda: now[0],
        sleep=sleep,
        texts_per_day=2,
    )
    fake = FakeDocumentWriter()
    result = run_batch(
        [("d1", small_1), ("d2", large), ("d3", small_2)],
        writer=fake,
        embedder=embedder,
    )

    assert [item.status for item in result.items] == ["ready", "failed", "ready"]
    assert result.items[1].error is not None
    assert "daily embedding limit" in result.items[1].error
    assert result.done == 2
    assert result.failed == 1
    assert calls == [1, 1]
