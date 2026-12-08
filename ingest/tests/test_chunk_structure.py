"""Tests for issue #79: structure-first chunks with overlap inside one unit."""

from __future__ import annotations

from pathlib import Path

import pytest

import steps.chunk as chunk_module
from config import CHARS_PER_TOKEN, CHUNK_TARGET_TOKENS
from models.chunk import Page, Section
from steps.chunk import chunk
from steps.parse import parse
from tests.pdf_factory import near_empty_pdf
from text_budget import OVERLAP_TOKENS, estimate_tokens


def words(count: int, seed: str) -> str:
    return " ".join(f"{seed}{index}" for index in range(count))


def _overlap_tail(first: str, second: str) -> str:
    """The longest suffix of `first` that is a prefix of `second`."""
    for start in range(len(first)):
        tail = first[start:]
        if second.startswith(tail):
            return tail
    return ""


def _shares_run(first: str, second: str, length: int = 40) -> bool:
    return any(first[index : index + length] in second for index in range(len(first) - length + 1))


def test_size_split_never_crosses_sections() -> None:
    chunks = chunk(
        "doc",
        [
            Section(number=1, heading_path="Part One", text=words(400, "one")),
            Section(number=2, heading_path="Part Two", text=words(400, "two")),
        ],
    )
    assert len(chunks) > 2
    assert not any("one" in item.text and "two" in item.text for item in chunks)
    for item in chunks:
        if item.section == "Part One":
            assert "one" in item.text
        else:
            assert item.section == "Part Two"
            assert "two" in item.text


def test_pieces_of_one_section_overlap_at_the_words() -> None:
    source = words(800, "w")
    chunks = chunk("doc", [Section(number=1, heading_path="Big", text=source)])
    overlap_chars = OVERLAP_TOKENS * CHARS_PER_TOKEN
    min_chunks = max(2, -(-len(source) // (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN)))
    assert len(chunks) >= min_chunks
    assert all(
        estimate_tokens(item.text) <= CHUNK_TARGET_TOKENS + OVERLAP_TOKENS for item in chunks
    )
    for prev, cur in zip(chunks, chunks[1:], strict=False):
        overlap = _overlap_tail(prev.text, cur.text)
        assert overlap
        assert overlap_chars - 50 <= len(overlap) <= overlap_chars
        assert not overlap.startswith(" ")


def test_a_short_tail_is_absorbed_before_overlap() -> None:
    word_count = (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN) // 9
    source = " ".join(f"word{index:04d}" for index in range(word_count)) + "\n\nOK."
    chunks = chunk("doc", [Page(number=1, text=source)])
    assert len(chunks) == 1
    assert chunks[0].text.endswith("OK.")
    assert estimate_tokens(chunks[0].text) == CHUNK_TARGET_TOKENS + 1


def test_overlap_stops_at_the_section_edge() -> None:
    chunks = chunk(
        "doc",
        [
            Section(number=1, heading_path="One", text=words(400, "one")),
            Section(number=2, heading_path="Two", text=words(400, "two")),
        ],
    )
    section_one = [item for item in chunks if item.section == "One"]
    section_two = [item for item in chunks if item.section == "Two"]
    assert _overlap_tail(section_one[-1].text, section_two[0].text) == ""
    assert not _shares_run(section_one[-1].text, section_two[0].text)
    assert not _shares_run(section_two[0].text, section_one[-1].text)


def test_no_overlap_when_the_overlap_is_zero(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chunk_module, "OVERLAP_TOKENS", 0)
    source = words(800, "w")
    chunks = chunk("doc", [Section(number=1, heading_path="Big", text=source)])
    min_chunks = max(2, -(-len(source) // (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN)))
    assert len(chunks) >= min_chunks
    assert all(estimate_tokens(item.text) <= CHUNK_TARGET_TOKENS for item in chunks)
    assert " ".join(item.text for item in chunks) == source


def test_size_comes_from_config(monkeypatch: pytest.MonkeyPatch) -> None:
    source = words(800, "w")
    big = chunk("doc", [Section(number=1, heading_path="Big", text=source)])
    monkeypatch.setattr(chunk_module, "CHUNK_TARGET_TOKENS", 50)
    small = chunk("doc", [Section(number=1, heading_path="Big", text=source)])
    assert len(small) > len(big)
    assert max(estimate_tokens(item.text) for item in small) < max(
        estimate_tokens(item.text) for item in big
    )


def test_a_near_empty_section_keeps_its_own_heading_path() -> None:
    chunks = chunk(
        "doc",
        [
            Section(number=1, heading_path="Part One", text=words(300, "one")),
            Section(number=2, heading_path="Appendix", text="Appendix"),
        ],
    )
    appendix = [item for item in chunks if "Appendix" in item.text]
    assert len(appendix) == 1
    assert appendix[0].section == "Appendix"
    assert not any("one" in item.text and "Appendix" in item.text for item in chunks)


def test_a_divider_page_is_its_own_chunk(tmp_path: Path) -> None:
    chunks = chunk("doc", parse(near_empty_pdf(str(tmp_path / "near-empty.pdf"))))
    assert sum(item.text.count("Thank you") for item in chunks) == 1
    assert [item.page for item in chunks if "Thank you" in item.text] == [2]


def test_split_block_repeats_the_label_and_header() -> None:
    header = "[Budget, rows 2-21]\nDate | Amount | Note"
    rows = "\n".join(f"2026-11-{day:02d} | 1000 | row {day} " + "x" * 90 for day in range(1, 21))
    block = Section(
        number=1,
        heading_path="Budget",
        text=f"{header}\n{rows}",
        sheet="Budget",
        row=2,
        header=header,
    )
    chunks = chunk("doc", [block])
    assert len(chunks) > 1
    assert all(item.text.startswith(header + "\n") for item in chunks)
    assert all(item.text.count("Date | Amount | Note") == 1 for item in chunks)
    assert all(item.sheet == "Budget" for item in chunks)
    assert all(item.row == 2 for item in chunks)


def test_split_csv_block_repeats_the_label_and_header() -> None:
    header = "[CSV, rows 2-21]\nDate | Amount | Note"
    rows = "\n".join(f"2026-11-{day:02d} | 1000 | row {day} " + "x" * 90 for day in range(1, 21))
    block = Section(number=1, text=f"{header}\n{rows}", sheet=None, row=2, header=header)
    chunks = chunk("doc", [block])
    assert len(chunks) > 1
    assert all(item.text.startswith(header + "\n") for item in chunks)
    assert all(item.sheet is None for item in chunks)
    assert all(item.row == 2 for item in chunks)


def test_no_words_are_lost_or_invented_when_a_section_splits() -> None:
    source = words(800, "w")
    chunks = chunk("doc", [Section(number=1, heading_path="Big", text=source)])
    seen = set(" ".join(item.text for item in chunks).split())
    assert seen == set(source.split())


def test_indexes_stay_contiguous_and_typed() -> None:
    units: list[Page | Section] = [
        Page(number=1, text="page one content"),
        Section(number=2, heading_path="Budget", text="row one | 10", sheet="Budget", row=2),
    ]
    chunks = chunk("doc", units)
    assert [item.chunk_index for item in chunks] == list(range(len(chunks)))
    assert [item.page for item in chunks] == [1, None]
    assert [item.sheet for item in chunks] == [None, "Budget"]
    assert [item.row for item in chunks] == [None, 2]
    assert [item.section for item in chunks] == [None, "Budget"]
