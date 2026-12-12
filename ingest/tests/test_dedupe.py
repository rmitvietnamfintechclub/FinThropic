"""Tests for issue #149: identical chunks in different files get the same text_hash."""

from __future__ import annotations

import unicodedata
from pathlib import Path
from typing import Any

import pytest

from ai.embedder import FakeEmbedder
from models.chunk import Chunk, Context
from pipeline import run_batch
from repositories.documents import FakeDocumentWriter, SupabaseDocumentWriter
from steps.dedupe import DedupeStep, normalise_text, text_hash
from tests.pdf_factory import text_pdf


def _chunk(text: str, document_id: str = "doc") -> Chunk:
    return Chunk(document_id=document_id, page=1, chunk_index=0, text=text)


def test_normalising_ignores_spacing_and_unicode_form() -> None:
    composed = "Quy định ngân sách"  # "Quy định ngân sách", precomposed
    decomposed = "Quy d̃inh"  # not the same text: must stay different
    assert normalise_text("  Budget\n\nrules \t apply  ") == "Budget rules apply"
    assert text_hash("Budget\nrules") == text_hash("  Budget   rules ")
    # NFD (letter + combining marks) and NFC (one code point) read the same and hash the same.
    assert text_hash(unicodedata.normalize("NFD", composed)) == text_hash(composed)
    assert text_hash(decomposed) != text_hash(composed)


def test_different_text_gets_a_different_hash() -> None:
    assert text_hash("The Treasurer signs.") != text_hash("The President signs.")
    assert text_hash("Budget") != text_hash("budget"), "letter case is kept: it can change meaning"


def test_the_hash_is_hex_sha256() -> None:
    value = text_hash("Budget rules")
    assert len(value) == 64
    assert int(value, 16) >= 0


def test_the_step_sets_the_hash_on_every_chunk() -> None:
    ctx = Context(document_id="doc", path="unused")
    ctx.chunks = [_chunk("First chunk."), _chunk("Second  chunk.")]
    DedupeStep().run(ctx)
    assert [chunk.text_hash for chunk in ctx.chunks] == [
        text_hash("First chunk."),
        text_hash("Second chunk."),
    ]


def test_the_same_pages_in_two_files_give_the_same_hashes(tmp_path: Path) -> None:
    """Two files, one the copy of the other under a new name: every chunk matches a chunk."""
    first = text_pdf(str(tmp_path / "rules-2026.pdf"), pages=3)
    second = text_pdf(str(tmp_path / "rules-2026-copy.pdf"), pages=3)
    writer = FakeDocumentWriter()

    result = run_batch(
        [("rules", first), ("rules-copy", second)],
        writer=writer,
        embedder=FakeEmbedder(),
    )
    assert result.done == 2

    saved = {document_id: chunks for document_id, chunks, _, _, _ in writer.saved}
    rules = [chunk.text_hash for chunk in saved["rules"]]
    copy = [chunk.text_hash for chunk in saved["rules-copy"]]
    assert all(rules)
    assert len(rules) == 3
    assert copy == rules, "the copy's chunks carry the same fingerprints"
    assert len(set(rules)) == 3, "different pages of one file stay different"


def test_the_writer_sends_the_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "http://supabase.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    bodies: list[dict[str, Any]] = []

    def transport(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        bodies.append(body)
        return 204, {}

    chunk = _chunk("Budget rules")
    chunk.embedding = [0.1]
    chunk.text_hash = text_hash(chunk.text)
    SupabaseDocumentWriter(transport).save_result("doc", [chunk], [])
    assert bodies[0]["p_chunks"][0]["text_hash"] == text_hash("Budget rules")
