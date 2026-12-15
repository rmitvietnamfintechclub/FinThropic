"""Tests for issue #62: the Embedder port, the Gemini adapter and the embed step."""

from __future__ import annotations

import math
import os
from typing import Any

import httpx
import pytest

from ai.embedder import (
    TASK_DOCUMENT,
    TASK_QUERY,
    EmbeddingError,
    FakeEmbedder,
    GeminiEmbedder,
    TransientTransportError,
    Transport,
    _httpx_transport,
    build_embedder,
)
from config import (
    CHARS_PER_TOKEN,
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MAX_TOKENS_PER_CALL,
    EMBEDDING_TEXTS_PER_MINUTE,
    EMBEDDING_TOKENS_PER_MINUTE,
    PIPELINE_VERSION,
)
from models.chunk import Chunk, Context
from pipeline import default_steps
from steps.embed import EmbedStep
from text_budget import estimate_tokens


class FakeClock:
    """Virtual monotonic clock: sleep() advances time without blocking."""

    def __init__(self, start: float = 0.0) -> None:
        self.now = start
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


def _vectors(count: int, dimensions: int, scale: float = 1.0) -> list[list[float]]:
    return [
        [(((index + 1) * (position + 1)) % 97 + 1) * scale for position in range(dimensions)]
        for index in range(count)
    ]


def _transport_returning(vectors: list[list[float]], calls: list[dict[str, Any]]) -> Transport:
    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        calls.append(payload)
        body: dict[str, Any] = {"embeddings": [{"values": vector} for vector in vectors]}
        return 200, body

    return transport


def test_one_request_per_batch_of_100() -> None:
    batches: list[int] = []
    clock = FakeClock()

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        requests = payload["requests"]
        batches.append(len(requests))
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(len(requests), EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    vectors = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
    ).embed([f"text {index}" for index in range(250)], TASK_DOCUMENT)
    assert batches == [100, 100, 50]
    assert clock.sleeps == [60.0, 60.0]
    assert len(vectors) == 250


def test_120_chunk_document_splits_under_token_budget_and_paces() -> None:
    clock = FakeClock()
    sent: list[tuple[float, int, int]] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        requests = payload["requests"]
        texts = [item["content"]["parts"][0]["text"] for item in requests]
        tokens = sum(estimate_tokens(text) for text in texts)
        sent.append((clock(), len(requests), tokens))
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(len(requests), EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    # 120 chunks of 500 estimated tokens each (60,000 tokens total).
    chunks = ["x" * (500 * CHARS_PER_TOKEN) for _ in range(120)]
    vectors = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
    ).embed(chunks, TASK_DOCUMENT)

    assert len(vectors) == 120
    assert [count for _, count, _ in sent] == [50, 50, 20]
    assert all(tokens <= EMBEDDING_MAX_TOKENS_PER_CALL for _, _, tokens in sent)
    assert clock.sleeps == [60.0, 60.0]
    # Every 60-second sliding window stays within both token and text limits.
    for timestamp, _, _ in sent:
        in_window = [entry for entry in sent if timestamp - 60.0 < entry[0] <= timestamp]
        assert sum(entry[1] for entry in in_window) <= EMBEDDING_TEXTS_PER_MINUTE
        assert sum(entry[2] for entry in in_window) <= EMBEDDING_TOKENS_PER_MINUTE


def test_rolling_window_waits_only_for_remaining_seconds() -> None:
    clock = FakeClock()
    call_times: list[float] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        requests = payload["requests"]
        call_times.append(clock())
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(len(requests), EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
    )
    embedder.embed(["short"] * 60, TASK_DOCUMENT)
    clock.now = 25.0
    embedder.embed(["short"] * 60, TASK_DOCUMENT)

    assert call_times == [0.0, 60.0]
    assert clock.sleeps == [35.0]


def test_daily_limit_fails_fast_before_any_call() -> None:
    calls: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        calls.append(1)
        return 200, {"embeddings": []}

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        texts_per_day=1000,
    )
    with pytest.raises(EmbeddingError, match=r"daily embedding limit of 1000 texts exceeded"):
        embedder.embed(["x"] * 1001, TASK_DOCUMENT)
    assert calls == []


def test_daily_limit_tracks_cumulative_usage_across_calls() -> None:
    clock = FakeClock()
    sent_counts: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        count = len(payload["requests"])
        sent_counts.append(count)
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(count, EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
        texts_per_day=10,
    )
    embedder.embed(["a"] * 7, TASK_DOCUMENT)
    with pytest.raises(EmbeddingError, match=r"7 used, 4 needed"):
        embedder.embed(["b"] * 4, TASK_DOCUMENT)
    # Remaining 3 texts still fit without having wasted calls on the rejected 4-text batch.
    vectors = embedder.embed(["c"] * 3, TASK_DOCUMENT)
    assert len(vectors) == 3
    assert sent_counts == [7, 3]


def test_oversized_single_text_within_minute_limit_is_sent_alone() -> None:
    clock = FakeClock()
    batches: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        count = len(payload["requests"])
        batches.append(count)
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(count, EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
        max_tokens_per_call=100,
        tokens_per_minute=150,
    )
    texts = [
        "a" * (40 * CHARS_PER_TOKEN),
        "b" * (120 * CHARS_PER_TOKEN),
        "c" * (40 * CHARS_PER_TOKEN),
    ]
    vectors = embedder.embed(texts, TASK_DOCUMENT)
    assert len(vectors) == 3
    assert batches == [1, 1, 1]


def test_single_text_exceeding_minute_token_limit_fails_fast() -> None:
    calls: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        calls.append(1)
        return 200, {"embeddings": []}

    embedder = GeminiEmbedder(api_key="k", transport=transport, tokens_per_minute=100)
    with pytest.raises(EmbeddingError, match=r"exceeds per-minute limit of 100"):
        embedder.embed(["a" * (101 * CHARS_PER_TOKEN)], TASK_DOCUMENT)
    assert calls == []


def test_retry_429_counts_attempt_in_window_but_only_success_toward_daily_limit() -> None:
    clock = FakeClock()
    attempts: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        count = len(payload["requests"])
        attempts.append(count)
        if len(attempts) == 1:
            return 429, {"error": "rate limited"}
        body: dict[str, Any] = {
            "embeddings": [{"values": row} for row in _vectors(count, EMBEDDING_DIMENSIONS)]
        }
        return 200, body

    embedder = GeminiEmbedder(
        api_key="k",
        transport=transport,
        clock=clock,
        sleep=clock.sleep,
        texts_per_minute=100,
        texts_per_day=100,
    )
    embedder.embed(["x"] * 60, TASK_DOCUMENT)
    # 60 failed + 60 succeeded in the rolling window (120 > 100), so the next 40 must pace,
    # while daily usage is only 60 so 40 still fits within texts_per_day=100.
    embedder.embed(["y"] * 40, TASK_DOCUMENT)
    assert attempts == [60, 60, 40]
    assert clock.sleeps == [2, 58.0]


def test_build_embedder_reads_rate_limit_env_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.setenv("EMBEDDING_TOKENS_PER_MINUTE", "120000")
    monkeypatch.setenv("EMBEDDING_TEXTS_PER_MINUTE", "250")
    monkeypatch.setenv("EMBEDDING_TEXTS_PER_DAY", "5000")

    embedder = build_embedder()
    assert isinstance(embedder, GeminiEmbedder)
    assert embedder._tokens_per_minute == 120_000
    assert embedder._texts_per_minute == 250
    assert embedder._texts_per_day == 5_000


@pytest.mark.parametrize(
    ("var_name", "bad_value"),
    [
        ("EMBEDDING_TOKENS_PER_MINUTE", "not-a-number"),
        ("EMBEDDING_TEXTS_PER_MINUTE", "0"),
        ("EMBEDDING_TEXTS_PER_DAY", "-5"),
    ],
)
def test_build_embedder_rejects_invalid_rate_limit_env(
    monkeypatch: pytest.MonkeyPatch, var_name: str, bad_value: str
) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.setenv(var_name, bad_value)
    with pytest.raises(EmbeddingError, match=var_name):
        build_embedder()


def test_payload_sends_task_type_and_dimensions() -> None:
    calls: list[dict[str, Any]] = []
    embedder = GeminiEmbedder(
        api_key="k",
        transport=_transport_returning(_vectors(2, EMBEDDING_DIMENSIONS), calls),
    )
    embedder.embed(["one", "two"], TASK_DOCUMENT)
    requests = calls[0]["requests"]
    assert all(item["taskType"] == TASK_DOCUMENT for item in requests)
    assert all(item["outputDimensionality"] == EMBEDDING_DIMENSIONS for item in requests)
    assert all(item["model"] == "models/gemini-embedding-001" for item in requests)


def test_query_task_type() -> None:
    calls: list[dict[str, Any]] = []
    embedder = GeminiEmbedder(
        api_key="k",
        transport=_transport_returning(_vectors(1, EMBEDDING_DIMENSIONS), calls),
    )
    embedder.embed(["question"], TASK_QUERY)
    assert calls[0]["requests"][0]["taskType"] == TASK_QUERY


def test_vectors_are_768_and_unit_length() -> None:
    calls: list[dict[str, Any]] = []
    embedder = GeminiEmbedder(
        api_key="k",
        transport=_transport_returning(_vectors(2, EMBEDDING_DIMENSIONS, 3.5), calls),
    )
    vectors = embedder.embed(["one", "two"], TASK_DOCUMENT)
    assert all(len(vector) == EMBEDDING_DIMENSIONS for vector in vectors)
    assert all(
        abs(math.sqrt(sum(value * value for value in vector)) - 1.0) < 1e-9 for vector in vectors
    )


def test_retries_a_429_then_succeeds() -> None:
    attempts: list[int] = []
    sleeps: list[float] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        attempts.append(1)
        if len(attempts) < 2:
            return 429, {"error": "rate limited"}
        body: dict[str, Any] = {"embeddings": [{"values": _vectors(1, EMBEDDING_DIMENSIONS)[0]}]}
        return 200, body

    GeminiEmbedder(api_key="k", transport=transport, sleep=sleeps.append).embed(
        ["one"], TASK_DOCUMENT
    )
    assert len(attempts) == 2
    assert sleeps == [2]


def test_gives_up_after_three_attempts() -> None:
    sleeps: list[float] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        return 429, {"error": "rate limited"}

    with pytest.raises(EmbeddingError, match="3 attempts"):
        GeminiEmbedder(api_key="k", transport=transport, sleep=sleeps.append).embed(
            ["one"], TASK_DOCUMENT
        )
    assert sleeps == [2, 4]


def test_a_400_is_not_retried() -> None:
    calls: list[int] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        calls.append(1)
        return 400, {"error": "invalid api key"}

    with pytest.raises(EmbeddingError, match="embedding failed"):
        GeminiEmbedder(api_key="bad", transport=transport).embed(["one"], TASK_DOCUMENT)
    assert len(calls) == 1


def test_a_400_reports_the_attempt_that_failed() -> None:
    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        return 400, {"error": "invalid api key"}

    with pytest.raises(EmbeddingError, match=r"after 1 attempt\b"):
        GeminiEmbedder(api_key="bad", transport=transport).embed(["one"], TASK_DOCUMENT)


def test_build_embedder_keeps_the_web_model_id(monkeypatch: pytest.MonkeyPatch) -> None:
    # chunks.embedding_model must hold the same 'provider:model' string as the web gateway.
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.setenv("AI_EMBEDDING_MODEL", "google:gemini-embedding-2")
    assert build_embedder().model == "google:gemini-embedding-2"


def test_build_embedder_defaults_to_the_web_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.delenv("AI_EMBEDDING_MODEL", raising=False)
    assert build_embedder().model == "google:gemini-embedding-001"


def test_build_embedder_accepts_a_bare_model_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.setenv("AI_EMBEDDING_MODEL", "gemini-embedding-001")
    assert build_embedder().model == "google:gemini-embedding-001"


def test_the_api_key_is_sent_in_a_header_not_the_url() -> None:
    seen: list[tuple[str, dict[str, str]]] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        seen.append((url, headers))
        return 200, {"embeddings": [{"values": _vectors(1, EMBEDDING_DIMENSIONS)[0]}]}

    GeminiEmbedder(api_key="secret-key", transport=transport).embed(["one"], TASK_DOCUMENT)
    url, headers = seen[0]
    assert "secret-key" not in url
    assert headers == {"x-goog-api-key": "secret-key"}


def test_a_timeout_is_retried_then_reported_as_embedding_error() -> None:
    sleeps: list[float] = []

    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        raise TransientTransportError("ReadTimeout")

    with pytest.raises(EmbeddingError, match=r"after 3 attempts \(no response: ReadTimeout\)"):
        GeminiEmbedder(api_key="k", transport=transport, sleep=sleeps.append).embed(
            ["one"], TASK_DOCUMENT
        )
    assert sleeps == [2, 4]


@pytest.mark.parametrize(
    "body",
    [{}, {"embeddings": [{}]}, {"embeddings": "oops"}, {"embeddings": [None]}],
)
def test_a_malformed_200_body_is_an_embedding_error(body: dict[str, Any]) -> None:
    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        return 200, body

    with pytest.raises(EmbeddingError):
        GeminiEmbedder(api_key="k", transport=transport).embed(["one"], TASK_DOCUMENT)


def test_httpx_transport_turns_a_non_json_error_page_into_a_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def post(url: str, **kwargs: Any) -> httpx.Response:
        return httpx.Response(503, text="<html>Service Unavailable</html>")

    monkeypatch.setattr(httpx, "post", post)
    status, body = _httpx_transport("https://example.test", {}, {})
    assert status == 503
    assert "Service Unavailable" in body["error"]


def test_httpx_transport_raises_transient_on_a_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    def post(url: str, **kwargs: Any) -> httpx.Response:
        raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(httpx, "post", post)
    with pytest.raises(TransientTransportError, match="ReadTimeout"):
        _httpx_transport("https://example.test", {}, {})


def test_build_embedder_rejects_a_non_google_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")
    monkeypatch.setenv("AI_EMBEDDING_MODEL", "openai:text-embedding-3-large")
    with pytest.raises(EmbeddingError, match="google provider"):
        build_embedder()


def test_wrong_dimension_is_rejected() -> None:
    calls: list[dict[str, Any]] = []
    embedder = GeminiEmbedder(
        api_key="k",
        transport=_transport_returning(_vectors(1, 1536), calls),
    )
    with pytest.raises(EmbeddingError, match="expected 768 dimensions, got 1536"):
        embedder.embed(["one"], TASK_DOCUMENT)


def test_fake_embedder_is_deterministic_and_normalised() -> None:
    fake = FakeEmbedder()
    vectors = fake.embed(["alpha", "beta", "alpha"], TASK_DOCUMENT)
    assert all(len(vector) == EMBEDDING_DIMENSIONS for vector in vectors)
    assert all(
        abs(math.sqrt(sum(value * value for value in vector)) - 1.0) < 1e-9 for vector in vectors
    )
    assert vectors[0] == vectors[2]
    assert vectors[0] != vectors[1]


def test_step_fills_embedding_model_and_pipeline_version() -> None:
    ctx = Context(document_id="doc-1", path="x.pdf")
    ctx.chunks = [
        Chunk(document_id="doc-1", page=1, chunk_index=0, text="one"),
        Chunk(document_id="doc-1", page=1, chunk_index=1, text="two"),
    ]
    out = EmbedStep(embedder=FakeEmbedder()).run(ctx)
    assert all(len(chunk.embedding or []) == EMBEDDING_DIMENSIONS for chunk in out.chunks)
    assert all(chunk.embedding_model == "fake-embedder" for chunk in out.chunks)
    assert all(chunk.pipeline_version == PIPELINE_VERSION for chunk in out.chunks)


def test_step_without_chunks_needs_no_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_PAID_API_KEY", raising=False)
    ctx = Context(document_id="doc-1", path="x.pdf")
    out = EmbedStep().run(ctx)
    assert out.chunks == []


def test_step_without_a_key_names_the_variable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_PAID_API_KEY", raising=False)
    ctx = Context(document_id="doc-1", path="x.pdf")
    ctx.chunks = [Chunk(document_id="doc-1", page=1, chunk_index=0, text="one")]
    with pytest.raises(EmbeddingError, match="GEMINI_PAID_API_KEY"):
        EmbedStep().run(ctx)


def test_default_pipeline_still_constructs_without_a_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("GEMINI_PAID_API_KEY", raising=False)
    assert [step.name for step in default_steps()] == [
        "parse",
        "chunk",
        "dedupe",
        "enrich",
        "embed",
        "store",
    ]


@pytest.mark.skipif(not os.environ.get("GEMINI_PAID_API_KEY"), reason="needs GEMINI_PAID_API_KEY")
def test_live_gemini_embedder_returns_unit_vectors() -> None:
    vectors = build_embedder().embed(["budget rules", "travel policy"], TASK_DOCUMENT)
    assert all(len(vector) == EMBEDDING_DIMENSIONS for vector in vectors)
    assert all(
        abs(math.sqrt(sum(value * value for value in vector)) - 1.0) < 1e-9 for vector in vectors
    )
    assert vectors[0] != vectors[1]
