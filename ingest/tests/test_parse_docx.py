"""Tests for issue #75: DOCX parsing, heading paths, tables and dispatch."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pytest

from models.chunk import Chunk
from steps.chunk import chunk
from steps.parse import UnsupportedFileTypeError, parse_any
from steps.parse_docx import parse_docx
from tests.docx_factory import (
    caption_below_table_docx,
    content_control_docx,
    empty_docx,
    header_docx,
    images_docx,
    images_in_heading_and_table_docx,
    keycap_social_post_docx,
    merged_header_docx,
    nfd_letter_spaced_docx,
    table_docx,
    two_headings_docx,
    vietnamese_docx,
)
from tests.pdf_factory import text_pdf
from tests.test_store import _missing_columns, columns_from_migrations

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"


def _write(tmp_path: Path, stream: BytesIO, name: str = "sample.docx") -> str:
    path = tmp_path / name
    path.write_bytes(stream.getvalue())
    return str(path)


def test_two_headings_produce_two_sections_with_their_paths(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, two_headings_docx()))
    assert len(sections) == 3
    assert [section.heading_path for section in sections] == [
        "1. Budget rules",
        "1. Budget rules > 1.1 Approval flow",
        "2. Events",
    ]


def test_section_text_starts_with_its_heading(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, two_headings_docx()))
    assert sections[0].text.startswith("1. Budget rules")


def test_table_rows_keep_their_reading_order(tmp_path: Path) -> None:
    section = parse_docx(_write(tmp_path, table_docx()))[0]
    lines = section.text.splitlines()
    assert lines.index("Month | Owner | Amount") > lines.index("Before the table.")
    assert lines.index("Month | Owner | Amount") < lines.index("After the table.")


def test_table_caption_is_kept(tmp_path: Path) -> None:
    section = parse_docx(_write(tmp_path, table_docx()))[0]
    lines = section.text.splitlines()
    assert lines.index("Table 1: Spending by month") + 1 == lines.index("Month | Owner | Amount")
    assert section.text.count("Table 1: Spending by month") == 1


def test_caption_below_a_table_is_kept(tmp_path: Path) -> None:
    section = parse_docx(_write(tmp_path, caption_below_table_docx()))[0]
    lines = section.text.splitlines()
    assert "Table 1: Spending by month" in lines
    assert lines.index("Table 1: Spending by month") > lines.index("March | Linh | 1500")


def test_a_paragraph_inside_a_content_control_is_read(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, content_control_docx()))
    assert "Inside the content control." in "\n".join(section.text for section in sections)


def test_a_merged_header_cell_appears_once(tmp_path: Path) -> None:
    section = parse_docx(_write(tmp_path, merged_header_docx()))[0]
    assert section.text.count("Merged title") == 1


def test_images_in_a_heading_and_a_table_cell_are_counted(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, images_in_heading_and_table_docx()))
    assert [section.image_count for section in sections] == [2, 0]


def test_header_text_is_ignored(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, header_docx()))
    assert all("Finthropic Club" not in section.text for section in sections)


def test_image_count_is_per_section(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, images_docx()))
    assert [section.image_count for section in sections] == [1, 0]


def test_vietnamese_text_is_preserved(tmp_path: Path) -> None:
    sections = parse_docx(_write(tmp_path, vietnamese_docx()))
    assert "Phí tham dự là 120 nghìn đồng" in "\n".join(section.text for section in sections)


def test_empty_document_returns_no_sections(tmp_path: Path) -> None:
    assert parse_docx(_write(tmp_path, empty_docx())) == []


def test_dispatch_reads_a_docx(tmp_path: Path) -> None:
    units = parse_any(_write(tmp_path, two_headings_docx(), "x.docx"))
    assert len(units) == 3


def test_dispatch_reads_a_pdf(tmp_path: Path) -> None:
    units = parse_any(text_pdf(str(tmp_path / "x.pdf")))
    assert [unit.number for unit in units] == [1, 2, 3, 4, 5]


def test_unsupported_suffix_raises(tmp_path: Path) -> None:
    path = tmp_path / "x.doc"
    path.write_bytes(b"legacy")
    with pytest.raises(UnsupportedFileTypeError, match=r"unsupported file type: \.doc"):
        parse_any(str(path))


def test_chunks_carry_the_heading_path(tmp_path: Path) -> None:
    chunks = chunk("doc-1", parse_docx(_write(tmp_path, two_headings_docx())))
    assert [item.section for item in chunks] == [
        "1. Budget rules",
        "1. Budget rules > 1.1 Approval flow",
        "2. Events",
    ]
    assert all(item.page is None for item in chunks)


def test_keycap_and_spaced_text_are_cleaned_without_joining_docx_lines(
    tmp_path: Path,
) -> None:
    section = parse_docx(_write(tmp_path, keycap_social_post_docx()))[0]
    assert section.heading_path == "Round 1 : Idea Proposal"
    assert section.text == (
        "Round 1 : Idea Proposal\nLink: https://example.org/1\nText: SOURCE\nMedia: picture"
    )


def test_letter_spaced_nfd_heading_is_normalised_and_joined(tmp_path: Path) -> None:
    section = parse_docx(_write(tmp_path, nfd_letter_spaced_docx()))[0]
    assert section.heading_path == "PHÍ THAM"
    assert section.text.startswith("PHÍ THAM\n")


def test_contract_still_passes() -> None:
    columns = columns_from_migrations(MIGRATIONS, "chunks")
    assert _missing_columns(Chunk, columns) == []
