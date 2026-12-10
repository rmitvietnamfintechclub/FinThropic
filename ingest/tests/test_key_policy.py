"""Tests for issue #141: club documents are embedded with the paid key only, never another key."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

import ai.embedder
from ai.embedder import EmbeddingError
from config import EMBEDDING_DIMENSIONS
from pipeline import run_batch
from repositories.documents import FakeDocumentWriter
from tests.pdf_factory import text_pdf


def _recording_transport(
    headers_seen: list[dict[str, str]],
) -> ai.embedder.Transport:
    def transport(
        url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> tuple[int, dict[str, Any]]:
        headers_seen.append(headers)
        count = len(payload["requests"])
        return 200, {"embeddings": [{"values": [1.0] * EMBEDDING_DIMENSIONS}] * count}

    return transport


def test_a_run_without_the_paid_key_stops_before_any_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GEMINI_PAID_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "free-key")  # present, and must never be used
    headers_seen: list[dict[str, str]] = []
    monkeypatch.setattr(ai.embedder, "_httpx_transport", _recording_transport(headers_seen))
    writer = FakeDocumentWriter()
    pdf = text_pdf(str(tmp_path / "club.pdf"), pages=1)

    with pytest.raises(
        EmbeddingError,
        match="GEMINI_PAID_API_KEY is not set: club documents are embedded with the paid key only",
    ):
        run_batch([("doc-1", pdf)], writer=writer, batch_id="b1")

    assert headers_seen == []
    assert writer.calls == []
    assert writer.batch_progress == []


def test_a_run_with_the_paid_key_sends_only_the_paid_key(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "paid-key")
    monkeypatch.setenv("GEMINI_API_KEY", "free-key")
    monkeypatch.delenv("AI_EMBEDDING_MODEL", raising=False)
    headers_seen: list[dict[str, str]] = []
    monkeypatch.setattr(ai.embedder, "_httpx_transport", _recording_transport(headers_seen))
    pdf = text_pdf(str(tmp_path / "club.pdf"), pages=1)

    result = run_batch([("doc-1", pdf)], writer=FakeDocumentWriter())

    assert result.done == 1
    assert headers_seen
    assert all(headers == {"x-goog-api-key": "paid-key"} for headers in headers_seen)
