"""Tests for issue #292: control bytes never reach a PostgreSQL text column."""

from __future__ import annotations

import logging
from pathlib import Path

import pymupdf
import pytest
from openpyxl.utils.exceptions import IllegalCharacterError

from cleaning import clean_pages, clean_sections, sanitise_text
from models.chunk import Context, Page, Section
from repositories.documents import FakeDocumentWriter
from steps.chunk import ChunkStep
from steps.parse import ParseStep, parse, parse_any
from steps.store import StoreStep

NUL = "\x00"
CONTROLS = "\x00\x01\x07\x08\x0b\x0c\x0e\x1f"


def _csv_with_nul(tmp_path: Path) -> str:
    path = tmp_path / "nul.csv"
    path.write_bytes(b"Name,Note\nalpha,beta\x00gamma\n")
    return str(path)


def _pdf_with_text(text: str, path: Path) -> str:
    document = pymupdf.open()  # type: ignore[no-untyped-call]
    document.new_page().insert_text((72, 100), text)
    document.save(str(path))  # type: ignore[no-untyped-call]
    document.close()  # type: ignore[no-untyped-call]
    return str(path)


def _pdf_with_nul(tmp_path: Path) -> str:
    return _pdf_with_text("alpha beta" + NUL + "gamma", tmp_path / "nul.pdf")


def _assert_clean(text: str | None) -> None:
    for control in CONTROLS:
        assert control not in (text or ""), f"{control!r} survived in {text!r}"


def test_sanitise_text_turns_a_nul_into_a_space() -> None:
    assert sanitise_text("beta" + NUL + "gamma") == "beta gamma"


def test_sanitise_text_keeps_tab_newline_and_carriage_return() -> None:
    text = "row\tone\ntwo\r\nthree"
    assert sanitise_text(text) == text


def test_sanitise_text_removes_the_other_c0_controls() -> None:
    assert sanitise_text("a\x01b\x0bc\x0cd\x1fe") == "a b c d e"


def test_a_csv_with_a_nul_byte_parses_clean(tmp_path: Path) -> None:
    units = parse_any(_csv_with_nul(tmp_path))
    text = "\n".join(unit.text for unit in units)
    _assert_clean(text)
    assert "beta gamma" in text  # the word boundary survives, "betagamma" would not


def test_a_pdf_with_a_nul_byte_parses_clean_through_parse_itself(tmp_path: Path) -> None:
    """`parse()` is called directly by tests and by any future caller: it must clean too."""
    pages = parse(_pdf_with_nul(tmp_path))
    _assert_clean("\n".join(page.text for page in pages))
    assert "beta gamma" in pages[0].text


def test_a_page_of_only_nul_bytes_is_no_readable_text(tmp_path: Path) -> None:
    from steps.parse import NoReadableTextError

    path = _pdf_with_text(NUL, tmp_path / "only_nul.pdf")
    with pytest.raises(NoReadableTextError):
        parse(path)


def test_section_fields_are_cleaned_and_the_rest_is_kept() -> None:
    section = Section(
        number=3,
        text="body" + NUL + "text",
        heading_path="1. Budget" + NUL + "rules",
        sheet="Bud" + NUL + "get",
        row=7,
        header="Name | Cos" + NUL + "t",
    )
    cleaned = clean_sections([section], "x.xlsx")[0]
    _assert_clean(cleaned.text)
    _assert_clean(cleaned.heading_path)
    _assert_clean(cleaned.sheet)
    _assert_clean(cleaned.header)
    assert cleaned.number == 3
    assert cleaned.row == 7
    assert cleaned.text == "body text"


def test_page_text_is_cleaned_and_the_image_count_is_kept() -> None:
    cleaned = clean_pages([Page(number=2, text="a" + NUL + "b", image_count=4)], "x.pdf")[0]
    assert cleaned.text == "a b"
    assert cleaned.number == 2
    assert cleaned.image_count == 4


def test_the_store_payload_carries_no_control_bytes(tmp_path: Path) -> None:
    writer = FakeDocumentWriter()
    ctx = Context(document_id="d1", path=_csv_with_nul(tmp_path))
    for step in (ParseStep(), ChunkStep(), StoreStep(writer)):
        ctx = step.run(ctx)
    assert writer.saved, "the store step wrote nothing"
    for chunk in writer.saved[0][1]:
        _assert_clean(chunk.text)
        _assert_clean(chunk.section)
        _assert_clean(chunk.sheet)


def test_a_label_of_only_control_bytes_becomes_none() -> None:
    section = Section(number=1, text="body", heading_path=NUL * 3, sheet=" ")
    cleaned = clean_sections([section], "x.docx")[0]
    assert cleaned.heading_path is None
    assert cleaned.sheet is None


def test_the_count_is_logged(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING, logger="ingest"):
        parse_any(_csv_with_nul(tmp_path))
    assert any("control byte" in record.getMessage() for record in caplog.records)


def test_xml_formats_cannot_carry_a_nul_at_all() -> None:
    """Why there is no DOCX or XLSX fixture: both libraries refuse to write the byte.

    XML cannot represent U+0000, so a compliant DOCX or XLSX cannot hold one. The
    sanitiser still runs for them — it costs one pass and covers a non-compliant file
    from another tool.
    """
    from docx import Document

    with pytest.raises(ValueError, match="XML compatible"):
        Document().add_paragraph("a" + NUL + "b")

    import openpyxl

    sheet = openpyxl.Workbook().active
    assert sheet is not None
    with pytest.raises(IllegalCharacterError):
        sheet.append(["a" + NUL + "b"])
