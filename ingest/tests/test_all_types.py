"""Tests for issue #78: PDF, DOCX, XLSX and CSV all become located, embedded chunks.

One batch runs the whole pipeline (parse, chunk, enrich, embed, store) over one synthetic
fixture of each type, with the fake embedder and the fake writer: no network, no database.
Every stored chunk must carry the location its citation needs (PBI-010):
PDF the page, DOCX the heading path, XLSX the sheet and first row, CSV the first row.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from ai.embedder import FakeEmbedder
from config import EMBEDDING_DIMENSIONS, PIPELINE_VERSION
from models.chunk import Chunk
from pipeline import run_batch
from repositories.documents import FakeDocumentWriter

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "public"

# document id -> fixture file. The id is the file name, so a failure names the file.
FILES = {
    "pdf": "five-page-text.pdf",
    "docx": "headings.docx",
    "xlsx": "budget.xlsx",
    "csv": "events.csv",
}


@pytest.fixture(scope="module")
def saved() -> dict[str, list[Chunk]]:
    """Run one batch over the four files and return the stored chunks per type."""
    writer = FakeDocumentWriter()
    result = run_batch(
        [(kind, str(FIXTURES / name)) for kind, name in FILES.items()],
        writer=writer,
        embedder=FakeEmbedder(),
    )
    assert [(item.document_id, item.status, item.error) for item in result.items] == [
        (kind, "ready", None) for kind in FILES
    ], "every type is indexed in the same run"
    assert result.done == 4
    assert result.failed == 0
    return {document_id: chunks for document_id, chunks, _, _, _ in writer.saved}


def test_all_four_types_are_stored_once(saved: dict[str, list[Chunk]]) -> None:
    assert sorted(saved) == sorted(FILES)
    for kind, chunks in saved.items():
        assert chunks, f"{FILES[kind]} produced no chunk"


@pytest.mark.parametrize("kind", list(FILES))
def test_every_chunk_is_embedded_and_versioned(saved: dict[str, list[Chunk]], kind: str) -> None:
    for chunk in saved[kind]:
        assert chunk.document_id == kind
        assert chunk.text.strip()
        assert chunk.embedding is not None
        assert len(chunk.embedding) == EMBEDDING_DIMENSIONS
        assert chunk.embedding_model == FakeEmbedder.model
        assert chunk.pipeline_version == PIPELINE_VERSION
    indexes = [chunk.chunk_index for chunk in saved[kind]]
    assert indexes == list(range(len(indexes))), "chunk_index runs 0, 1, 2, ... in order"


def test_pdf_chunks_carry_the_page(saved: dict[str, list[Chunk]]) -> None:
    chunks = saved["pdf"]
    assert [chunk.page for chunk in chunks] == [1, 2, 3, 4, 5]
    for chunk in chunks:
        assert chunk.section is None
        assert chunk.sheet is None
        assert chunk.row is None


def test_docx_chunks_carry_the_heading_path(saved: dict[str, list[Chunk]]) -> None:
    chunks = saved["docx"]
    assert [chunk.section for chunk in chunks] == [
        "1. Budget rules",
        "1. Budget rules > 1.1 Approval flow",
        "2. Events",
    ]
    for chunk in chunks:
        assert chunk.page is None
        assert chunk.sheet is None
        assert chunk.row is None


def test_xlsx_chunks_carry_the_sheet_and_first_row(saved: dict[str, list[Chunk]]) -> None:
    chunks = saved["xlsx"]
    assert [(chunk.sheet, chunk.row) for chunk in chunks] == [
        ("Budget", 2),
        ("Budget", 22),
        ("Events", 2),
    ]
    for chunk in chunks:
        assert chunk.page is None
        assert chunk.section is None
    assert "Notes" not in {chunk.sheet for chunk in chunks}, "the hidden sheet is skipped"


def test_csv_chunks_carry_the_first_row(saved: dict[str, list[Chunk]]) -> None:
    chunks = saved["csv"]
    assert [(chunk.sheet, chunk.row) for chunk in chunks] == [(None, 2)]
    for chunk in chunks:
        assert chunk.page is None
        assert chunk.section is None


@pytest.mark.parametrize("kind", list(FILES))
def test_every_chunk_has_a_location_for_its_citation(
    saved: dict[str, list[Chunk]], kind: str
) -> None:
    """The one rule PBI-010 builds on: no chunk without a place to point to."""
    for chunk in saved[kind]:
        location = {
            "pdf": chunk.page,
            "docx": chunk.section,
            "xlsx": chunk.sheet is not None and chunk.row is not None,
            "csv": chunk.row,
        }[kind]
        assert location, f"{FILES[kind]} chunk {chunk.chunk_index} has no location"
