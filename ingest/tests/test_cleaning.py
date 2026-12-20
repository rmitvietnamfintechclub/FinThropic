"""Tests for issue #292 (control bytes) and #455 (readable cited passages)."""

from __future__ import annotations

import logging
import unicodedata
from pathlib import Path

import pymupdf
import pytest
from openpyxl.utils.exceptions import IllegalCharacterError

from cleaning import clean_pages, clean_sections, clean_text, sanitise_text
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


# The five-pass cleaning pipeline (#455) ------------------------------------------------------


def test_clean_text_replaces_control_bytes_and_keeps_layout_whitespace() -> None:
    assert clean_text("beta" + NUL + "gamma") == "beta gamma"
    layout = "row\tone\ntwo\r\nthree"
    assert clean_text(layout) == layout


@pytest.mark.parametrize("digit", "0123456789")
def test_keycap_digits_become_ascii_digits_with_or_without_variation_selector(digit: str) -> None:
    assert clean_text(f"{digit}\ufe0f\u20e3") == digit
    assert clean_text(f"{digit}\u20e3") == digit


def test_keycap_ten_becomes_ten() -> None:
    assert clean_text("\U0001f51f") == "10"


def test_round_number_emoji_becomes_a_plain_number() -> None:
    assert clean_text("Round 1\ufe0f\u20e3 : Idea Proposal") == "Round 1 : Idea Proposal"


def test_spaced_letters_in_an_isolated_run_are_joined() -> None:
    assert clean_text("S O U R C E · C F A  L E A R N I N G") == "SOURCE · CFA LEARNING"


def test_two_spaced_letters_are_not_joined() -> None:
    assert clean_text("A B") == "A B"


def test_spaced_letters_do_not_attach_across_underscores_or_digits() -> None:
    assert clean_text("var_a b c") == "var_a b c"
    assert clean_text("a b c1") == "a b c1"


def test_wrapped_bullet_continuation_joins_while_next_bullet_stays_separate() -> None:
    text = "- First item wraps\nonto the next line\n- Second item"
    assert (
        clean_text(text, join_lines=True) == "- First item wraps onto the next line\n- Second item"
    )


def test_spaced_letters_split_across_wrapped_lines_join_idempotently() -> None:
    assert clean_text("A B\nC D", join_lines=True) == "ABCD"


def test_word_gaps_of_two_or_more_spaces_survive_when_nothing_is_joined() -> None:
    assert clean_text("alpha  beta") == "alpha  beta"


def test_vietnamese_nfd_is_normalised_before_joining_spaced_letters() -> None:
    nfd_heading = "P H I\u0301  T H A M"
    assert not unicodedata.is_normalized("NFC", nfd_heading)
    cleaned = clean_text(nfd_heading)
    assert unicodedata.is_normalized("NFC", cleaned)
    assert cleaned == "PHÍ THAM"


def test_a_table_row_is_never_trimmed_or_letter_joined_but_is_sanitised() -> None:
    row = " | S O U R C E" + NUL + " | 1\ufe0f\u20e3 \t"
    assert clean_text(row) == " | S O U R C E  | 1 \t"
    assert clean_text(" | 100 | 200 ") == " | 100 | 200 "


def test_wrapped_lines_join_only_when_requested() -> None:
    wrapped = "FinTech Club members who are interested in CFA and\nFinance knowledge"
    assert clean_text(wrapped, join_lines=True) == (
        "FinTech Club members who are interested in CFA and Finance knowledge"
    )
    assert clean_text(wrapped) == wrapped


def test_join_lines_keeps_paragraph_breaks_between_blocks() -> None:
    assert clean_text("first line\n\nsecond line", join_lines=True) == "first line\n\nsecond line"


@pytest.mark.parametrize(
    "separate",
    [
        "Done.\nNext line",
        "Really!\nNext line",
        "Why?\nNext line",
        "Wait…\nNext line",
        "Note:\nNext line",
        'He said "Done."\nNext line',
        "“Done.”\nNext line",
        "(Done.)\nNext line",
        "[Done.]\nNext line",
        "«Done.»\nNext line",
    ],
)
def test_join_lines_keeps_sentence_ends_separate(separate: str) -> None:
    assert clean_text(separate, join_lines=True) == separate


def test_join_lines_keeps_bullets_separate() -> None:
    bullets = (
        "Items:\n• one\n•two\n◦ three\n▪ four\n▸ five\n→ six\n✓ seven\n✔ eight\n"
        "- nine\n– ten\n— eleven\n* twelve\n+ thirteen"
    )
    assert clean_text(bullets, join_lines=True) == bullets


def test_join_lines_keeps_numbered_and_lettered_items_separate() -> None:
    items = "Steps:\n1. First\n2) Second\n(3) Third\na. Fourth\nb) Fifth"
    assert clean_text(items, join_lines=True) == items


def test_negative_percent_is_not_a_bullet() -> None:
    assert clean_text("Growth was\n-5% last year", join_lines=True) == "Growth was -5% last year"


def test_join_lines_keeps_a_trailing_hyphen() -> None:
    assert clean_text("Hack-A-\nVenture", join_lines=True) == "Hack-A- Venture"


def test_join_lines_keeps_table_rows_separate() -> None:
    assert clean_text("Name | Value\nNext line", join_lines=True) == "Name | Value\nNext line"
    assert clean_text("First line\nCell | Value", join_lines=True) == "First line\nCell | Value"


def test_clean_pages_joins_wrapped_lines() -> None:
    pages = clean_pages(
        [Page(number=1, text="first line\nsecond line", image_count=0)],
        "x.pdf",
    )
    assert pages[0].text == "first line second line"


def test_clean_pages_converts_round_number_emojis() -> None:
    pages = clean_pages(
        [Page(number=1, text="Round 1\ufe0f\u20e3 : Idea Proposal", image_count=0)],
        "x.pdf",
    )
    assert pages[0].text == "Round 1 : Idea Proposal"


def test_clean_sections_keeps_line_breaks_and_cleans_every_label_the_same() -> None:
    section = Section(
        number=1,
        text="Round 1\ufe0f\u20e3 : Idea Proposal\nText: S O U R C E\nMedia: picture",
        heading_path="S O U R C E",
        sheet="S H E E T",
        row=2,
        header="S O U R C E\nRound 1\ufe0f\u20e3 : Idea Proposal",
    )
    cleaned = clean_sections([section], "x.docx")[0]
    assert cleaned.text == ("Round 1 : Idea Proposal\nText: SOURCE\nMedia: picture")
    assert "\n" in cleaned.text
    assert cleaned.heading_path == "SOURCE"
    assert cleaned.sheet == "SHEET"
    assert cleaned.header == "SOURCE\nRound 1 : Idea Proposal"


@pytest.mark.parametrize(
    ("text", "join_lines"),
    [
        ("S O U R C E · C F A  L E A R N I N G", False),
        ("P H I\u0301  T H A M", False),
        ("Round 1\ufe0f\u20e3 : Idea Proposal\nFinance knowledge", True),
        ("Hack-A-\nVenture", True),
        ("Items:\n• one\n-5% growth", False),
        ("row | x\nnext", True),
        (" | S O U R C E | 1\u20e3", False),
        ("alpha  beta", False),
        ("A B\nC D", True),
    ],
)
def test_clean_text_is_strictly_idempotent(text: str, join_lines: bool) -> None:
    once = clean_text(text, join_lines=join_lines)
    assert clean_text(once, join_lines=join_lines) == once
