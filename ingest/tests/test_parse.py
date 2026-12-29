"""Tests for issue #60: a PDF becomes pages with real numbers and image counts."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest

import steps.parse as parse_module
from models.chunk import Context
from steps.parse import (
    NoReadableTextError,
    OcrUnavailableError,
    ParseStep,
    PdfParseError,
    parse,
    read_raw_pages,
)
from tests.pdf_factory import (
    corrupt_pdf,
    footer_pdf,
    formatted_blocks_pdf,
    image_only_pdf,
    middle_footer_pdf,
    mixed_pdf,
    outlined_pdf,
    partly_repeated_pdf,
    printed_number_pdf,
    single_printed_number_pdf,
    table_pdf,
    text_pdf,
    two_blocks_pdf,
    year_once_pdf,
)


def test_five_page_pdf_numbered_one_to_five(tmp_path: Path) -> None:
    pages = parse(text_pdf(str(tmp_path / "five.pdf")))
    assert [p.number for p in pages] == [1, 2, 3, 4, 5]
    assert all(f"PAGE-{p.number}" in p.text for p in pages)
    assert all(p.image_count == 0 for p in pages)


def test_repeated_footer_removed(tmp_path: Path) -> None:
    pages = parse(footer_pdf(str(tmp_path / "footer.pdf")))
    assert all("Confidential" not in p.text for p in pages)
    assert all(f"PAGE-{p.number}" in p.text for p in pages)


def test_bare_page_numbers_removed(tmp_path: Path) -> None:
    pages = parse(footer_pdf(str(tmp_path / "numbers.pdf")))
    assert all(line.strip() != str(p.number) for p in pages for line in p.text.splitlines())


def test_table_numbers_are_not_page_numbers(tmp_path: Path) -> None:
    pages = parse(table_pdf(str(tmp_path / "table.pdf")))
    lines = [line for page in pages for line in page.text.splitlines()]
    assert all(number in lines for number in ("1500", "120", "2026"))


def test_bare_year_on_one_page_is_kept(tmp_path: Path) -> None:
    pages = parse(year_once_pdf(str(tmp_path / "year.pdf")))
    assert pages[1].text.splitlines()[-1] == "2026"


def test_printed_slide_numbers_without_a_majority_stay(tmp_path: Path) -> None:
    pages = parse(single_printed_number_pdf(str(tmp_path / "single.pdf")))
    assert pages[2].text.splitlines()[-1] == "75"


def test_scanned_pdf_raises_no_readable_text(tmp_path: Path) -> None:
    with pytest.raises(NoReadableTextError, match="no readable text"):
        parse(image_only_pdf(str(tmp_path / "scan.pdf")))


def test_page_with_image_reports_image_count(tmp_path: Path) -> None:
    pages = parse(mixed_pdf(str(tmp_path / "mixed.pdf")))
    assert pages[0].image_count == 1


def test_citation_uses_the_real_page_index(tmp_path: Path) -> None:
    pages = parse(printed_number_pdf(str(tmp_path / "printed.pdf")))
    assert [p.number for p in pages] == [1, 2, 3]
    assert pages[2].text.splitlines()[0] == "Printed slide 75"
    assert not any(line.strip() == "75" for line in pages[2].text.splitlines())


def test_line_on_two_of_six_pages_survives(tmp_path: Path) -> None:
    pages = parse(partly_repeated_pdf(str(tmp_path / "partly.pdf")))
    assert sum("Agenda item carried over." in p.text for p in pages) == 2


def test_corrupt_file_raises_parse_error(tmp_path: Path) -> None:
    with pytest.raises(PdfParseError, match="cannot read pdf"):
        parse(corrupt_pdf(str(tmp_path / "corrupt.pdf")))


def test_step_sets_pages_on_the_context(tmp_path: Path) -> None:
    ctx = Context(document_id="doc-1", path=text_pdf(str(tmp_path / "context.pdf")))
    out = ParseStep().run(ctx)
    assert out.pages
    assert out.chunks == []


def test_raw_pages_separate_text_blocks_with_one_blank_line(tmp_path: Path) -> None:
    raw = read_raw_pages(two_blocks_pdf(str(tmp_path / "blocks.pdf")))
    assert raw == [(1, ["First block", "", "Second block"], 0)]


def test_parse_keeps_a_paragraph_break_between_blocks(tmp_path: Path) -> None:
    pages = parse(two_blocks_pdf(str(tmp_path / "paragraphs.pdf")))
    assert pages[0].text == "First block\n\nSecond block"


def test_parse_cleans_spaced_heading_and_joins_wrapped_lines(tmp_path: Path) -> None:
    pages = parse(formatted_blocks_pdf(str(tmp_path / "formatted.pdf")))
    assert pages[0].text == (
        "SOURCE · CFA LEARNING\n\n"
        "FinTech Club members who are interested in CFA and Finance knowledge"
    )


def test_parse_collapses_blank_lines_left_by_a_removed_footer(tmp_path: Path) -> None:
    pages = parse(middle_footer_pdf(str(tmp_path / "middle.pdf")))
    assert [page.text for page in pages] == [
        f"Page {index} opening\n\nPage {index} closing." for index in (1, 2, 3)
    ]


def test_parse_trims_blank_lines_at_page_edges(tmp_path: Path) -> None:
    pages = parse(footer_pdf(str(tmp_path / "trim.pdf")))
    for page in pages:
        assert page.text == page.text.strip("\n")
        assert "\n\n\n" not in page.text


def test_words_drawn_as_shapes_are_read_with_ocr(tmp_path: Path) -> None:
    path = outlined_pdf(str(tmp_path / "printed.pdf"))
    with pymupdf.open(path) as doc:  # type: ignore[no-untyped-call]
        assert not doc[0].get_text().strip()

    text = " ".join(parse(path)[0].text.split())

    assert "every purchase above two hundred thousand dong" in text


def test_a_page_with_its_own_text_is_never_sent_to_ocr(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(page: object) -> list[object]:
        raise AssertionError("OCR was called")

    monkeypatch.setattr(parse_module, "_ocr_blocks", refuse)
    assert len(parse(text_pdf(str(tmp_path / "deck.pdf")))) == 5


def test_a_short_caption_keeps_its_exact_text(tmp_path: Path) -> None:
    text = parse(mixed_pdf(str(tmp_path / "mixed.pdf")))[0].text
    assert "Slide with a screenshot" in text
    assert "short caption" in text


def test_a_machine_without_ocr_fails_the_file_instead_of_indexing_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def missing(*args: object, **kwargs: object) -> None:
        raise RuntimeError("No tessdata specified and Tesseract is not installed")

    monkeypatch.setattr(pymupdf.Page, "get_textpage_ocr", missing)
    with pytest.raises(OcrUnavailableError, match="needs OCR"):
        parse(outlined_pdf(str(tmp_path / "printed.pdf")))
