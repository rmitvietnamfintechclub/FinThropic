"""Tests for issue #80: prefix the embedded text, never the stored citation text."""

from __future__ import annotations

from pathlib import Path

import pytest

import steps.enrich as enrich_module
from models.chunk import Chunk, Context, Page, Section
from pipeline import run
from repositories.documents import FakeDocumentWriter
from steps.chunk import ChunkStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.store import StoreStep


class RecordingEmbedder:
    model = "recording"

    def __init__(self) -> None:
        self.texts: list[str] = []

    def embed(self, texts: list[str], task: str) -> list[list[float]]:
        self.texts = list(texts)
        return [[0.0] for _ in texts]


def _section_chunk(text: str = "Budget rules body text.") -> Chunk:
    return Chunk(
        document_id="doc",
        page=None,
        chunk_index=0,
        text=text,
        section="1. Budget rules > 1.1 Approval flow",
    )


def _plain_chunk(text: str = "Budget rules body text.") -> Chunk:
    return Chunk(document_id="doc", page=1, chunk_index=0, text=text)


def test_a_section_chunk_starts_with_the_title_and_the_heading_path() -> None:
    chunk = _section_chunk()
    ctx = Context(
        document_id="doc",
        path=".../headings.docx",
        title="Headings",
        chunks=[chunk],
    )
    out = EnrichStep().run(ctx)
    assert out.embed_texts[0].startswith("Headings > 1. Budget rules > 1.1 Approval flow\n")
    assert out.chunks[0].text == "Budget rules body text."


def test_the_embedder_receives_the_enriched_text() -> None:
    chunk = _section_chunk("body")
    ctx = Context(document_id="doc", path="x.docx", title="Headings", chunks=[chunk])
    EnrichStep().run(ctx)
    recorder = RecordingEmbedder()
    EmbedStep(embedder=recorder).run(ctx)
    assert recorder.texts == ctx.embed_texts
    assert recorder.texts != [chunk.text]


def test_a_page_chunk_starts_with_the_title_only() -> None:
    ctx = Context(
        document_id="doc",
        path="x.pdf",
        title="doc",
        pages=[Page(number=1, text="page body")],
    )
    ChunkStep().run(ctx)
    out = EnrichStep().run(ctx)
    assert out.embed_texts[0].startswith("doc\n")
    assert " > " not in out.embed_texts[0].splitlines()[0]


def test_a_sheet_block_starts_with_the_title_and_keeps_its_label() -> None:
    label = "[Budget, rows 2-21]"
    block = Section(
        number=1,
        text=f"{label}\nDate,Amount\n2026-11-01,1000",
        sheet="Budget",
        row=2,
    )
    ctx = Context(document_id="doc", path="x.xlsx", title="budget", pages=[block])
    ChunkStep().run(ctx)
    out = EnrichStep().run(ctx)
    lines = out.embed_texts[0].splitlines()
    assert lines[0] == "budget"
    assert lines[1] == label
    assert out.embed_texts[0].count(label) == 1


def test_the_title_falls_back_to_the_path_stem(tmp_path: Path) -> None:
    chunk = _plain_chunk()
    ctx = Context(document_id="doc", path=str(tmp_path / "budget.xlsx"), chunks=[chunk])
    out = EnrichStep().run(ctx)
    assert out.embed_texts[0].startswith("budget\n")


def test_ctx_title_wins_over_the_path(tmp_path: Path) -> None:
    chunk = _plain_chunk()
    ctx = Context(
        document_id="doc",
        path=str(tmp_path / "tmp8xk2.docx"),
        title="Q4 budget",
        chunks=[chunk],
    )
    out = EnrichStep().run(ctx)
    assert out.embed_texts[0].startswith("Q4 budget\n")


def test_running_twice_does_not_double_the_prefix() -> None:
    chunk = _section_chunk()
    ctx = Context(document_id="doc", path="x.docx", title="Headings", chunks=[chunk])
    first = EnrichStep().run(ctx)
    first_texts = list(first.embed_texts)
    second = EnrichStep().run(ctx)
    assert second.embed_texts == first_texts
    assert len(second.embed_texts) == len(second.chunks)


def test_no_chunks_is_a_no_op() -> None:
    ctx = Context(document_id="doc", path="x.pdf", chunks=[])
    out = EnrichStep().run(ctx)
    assert out.embed_texts == []


def test_the_stored_text_stays_the_original() -> None:
    recorder = RecordingEmbedder()
    fake = FakeDocumentWriter()
    ctx = Context(
        document_id="doc",
        path=".../headings.docx",
        title="headings",
        pages=[
            Section(
                number=1,
                heading_path="1. Budget rules",
                text="Budget rules body text.",
            )
        ],
    )
    run(
        ctx,
        [ChunkStep(), EnrichStep(), EmbedStep(embedder=recorder), StoreStep(fake)],
        writer=fake,
    )
    assert [chunk.text for chunk in fake.saved[0][1]] == ["Budget rules body text."]
    assert recorder.texts == ["headings > 1. Budget rules\nBudget rules body text."]
    assert fake.calls == ["mark_processing", "save_result"]


def test_enrichment_is_off_when_the_flag_is_false(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(enrich_module, "ENRICH_CHUNKS", False)
    chunk = _section_chunk("raw body")
    ctx = Context(document_id="doc", path="x.docx", title="Headings", chunks=[chunk])
    EnrichStep().run(ctx)
    assert ctx.embed_texts == []
    recorder = RecordingEmbedder()
    EmbedStep(embedder=recorder).run(ctx)
    assert recorder.texts == ["raw body"]
