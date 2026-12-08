"""Tests for issue #82: a changed file is re-indexed without search ever seeing half a document.

The new chunks are embedded first. Only when every chunk has its vector does the worker make one
write, `replace_document_chunks`, which deletes the old chunks and inserts the new ones in one
transaction (ADR 0016; the database side is tested in supabase/tests/database/
03_replace_document_chunks.test.sql). So a failure while embedding deletes nothing, and a failure
while writing rolls the whole write back: either way the old chunks stay as they were.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from ai.embedder import EmbeddingError, FakeEmbedder
from models.chunk import Chunk
from pipeline import run_batch
from repositories.documents import FakeDocumentWriter, RepositoryError, SupabaseDocumentWriter
from steps.store import STORE_FAILED_ERROR
from tests.pdf_factory import text_pdf

DOC = "handbook"


class _TableWriter(FakeDocumentWriter):
    """A fake writer that keeps the chunks table and writes it the way the database function does.

    `save_result` is all or nothing: it changes `stored` only when the whole write succeeds.
    """

    def __init__(self, events: list[str], fail_write: bool = False) -> None:
        super().__init__()
        self.stored: dict[str, list[Chunk]] = {}
        self.events = events
        self.fail_write = fail_write

    def save_result(
        self,
        document_id: str,
        chunks: list[Chunk],
        warnings: list[str],
        status: str = "ready",
        error: str | None = None,
        content_hash: str | None = None,
    ) -> None:
        self.events.append("write")
        if self.fail_write or any(chunk.embedding is None for chunk in chunks):
            raise RepositoryError("the transaction was rolled back")
        super().save_result(document_id, chunks, warnings, status, error, content_hash)
        self.stored[document_id] = list(chunks)


class _RecordingEmbedder(FakeEmbedder):
    def __init__(self, events: list[str], fail: bool = False) -> None:
        self.events = events
        self.fail = fail

    def embed(self, texts: list[str], task: str) -> list[list[float]]:
        self.events.append("embed")
        if self.fail:
            raise EmbeddingError("the embedding service did not answer")
        return super().embed(texts, task)


def _indexed(tmp_path: Path, events: list[str]) -> tuple[_TableWriter, str]:
    """A ready document with 5 chunks (one per page), then its file is replaced by a 3-page one."""
    path = tmp_path / "handbook.pdf"
    text_pdf(str(path), pages=5)
    writer = _TableWriter(events)
    first = run_batch([(DOC, str(path))], writer=writer, embedder=FakeEmbedder())
    assert first.done == 1
    assert [chunk.page for chunk in writer.stored[DOC]] == [1, 2, 3, 4, 5]
    path.unlink()
    text_pdf(str(path), pages=3)  # the changed file: new content, new hash
    events.clear()
    return writer, str(path)


def _texts(chunks: list[Chunk]) -> list[str]:
    return [chunk.text for chunk in chunks]


def test_the_new_chunks_are_embedded_before_anything_is_written(tmp_path: Path) -> None:
    events: list[str] = []
    writer, path = _indexed(tmp_path, events)
    run_batch([(DOC, path)], writer=writer, embedder=_RecordingEmbedder(events))
    assert events == ["embed", "write"], "one embedding pass, then one write"


def test_a_failed_embedding_deletes_nothing(tmp_path: Path) -> None:
    events: list[str] = []
    writer, path = _indexed(tmp_path, events)
    old = list(writer.stored[DOC])

    result = run_batch([(DOC, path)], writer=writer, embedder=_RecordingEmbedder(events, fail=True))

    assert events == ["embed"], "nothing is written when embedding fails"
    assert result.items[0].status == "failed"
    assert result.items[0].error == "the embedding service did not answer"
    assert writer.stored[DOC] == old, "the old chunks are exactly as they were"
    assert [chunk.page for chunk in writer.stored[DOC]] == [1, 2, 3, 4, 5]


def test_a_failed_write_keeps_the_old_chunks(tmp_path: Path) -> None:
    events: list[str] = []
    writer, path = _indexed(tmp_path, events)
    old_texts = _texts(writer.stored[DOC])
    writer.fail_write = True

    result = run_batch([(DOC, path)], writer=writer, embedder=_RecordingEmbedder(events))

    assert events == ["embed", "write"]
    assert result.items[0].status == "failed"
    assert result.items[0].error == STORE_FAILED_ERROR
    assert _texts(writer.stored[DOC]) == old_texts, "the rolled-back write left the old chunks"


def test_a_successful_reindex_replaces_every_old_chunk(tmp_path: Path) -> None:
    events: list[str] = []
    writer, path = _indexed(tmp_path, events)

    result = run_batch([(DOC, path)], writer=writer, embedder=_RecordingEmbedder(events))

    assert result.items[0].status == "ready"
    chunks = writer.stored[DOC]
    assert [chunk.page for chunk in chunks] == [1, 2, 3], "no chunk of old pages 4 and 5 is left"
    assert [chunk.chunk_index for chunk in chunks] == [0, 1, 2]
    assert all(chunk.embedding is not None for chunk in chunks)


# The real writer ----------------------------------------------------------------------------


def _chunk(index: int, embedding: list[float] | None) -> Chunk:
    return Chunk(
        document_id=DOC,
        page=index + 1,
        chunk_index=index,
        text=f"chunk {index}",
        embedding=embedding,
        embedding_model="fake-embedder",
        pipeline_version="v3",
    )


@pytest.fixture
def supabase_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "http://supabase.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")


def test_the_real_writer_sends_every_chunk_in_one_request(supabase_env: None) -> None:
    requests: list[tuple[str, str, dict[str, Any]]] = []

    def transport(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        requests.append((method, url, body))
        return 204, {}

    chunks = [_chunk(index, [0.1, 0.2]) for index in range(3)]
    SupabaseDocumentWriter(transport).save_result(DOC, chunks, [], content_hash="abc")

    assert len(requests) == 1, "one request, so the database runs one transaction"
    method, url, body = requests[0]
    assert (method, url) == ("POST", "http://supabase.test/rest/v1/rpc/replace_document_chunks")
    assert [item["chunk_index"] for item in body["p_chunks"]] == [0, 1, 2]


def test_the_real_writer_sends_nothing_when_a_chunk_has_no_vector(supabase_env: None) -> None:
    requests: list[str] = []

    def transport(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        requests.append(url)
        return 204, {}

    chunks = [_chunk(0, [0.1, 0.2]), _chunk(1, None)]
    with pytest.raises(RepositoryError, match="chunk 1 has no embedding"):
        SupabaseDocumentWriter(transport).save_result(DOC, chunks, [])
    assert requests == [], "no request, so the old chunks are never deleted"
