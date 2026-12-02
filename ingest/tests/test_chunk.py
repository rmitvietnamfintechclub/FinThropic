"""Tests for issue #61: page text becomes chunks that keep document, page and position."""

from __future__ import annotations

from pathlib import Path

from config import CHARS_PER_TOKEN, CHUNK_TARGET_TOKENS
from models.chunk import Context, Page, Section
from steps.chunk import ChunkStep, chunk
from steps.parse import parse
from tests.chunk_questions import QUESTIONS
from tests.pdf_factory import near_empty_pdf, text_pdf
from text_budget import OVERLAP_TOKENS, estimate_tokens


def test_one_chunk_per_page_and_positions_increase(tmp_path: Path) -> None:
    chunks = chunk("doc-1", parse(text_pdf(str(tmp_path / "five.pdf"))))
    assert [c.page for c in chunks] == [1, 2, 3, 4, 5]
    assert [c.chunk_index for c in chunks] == [0, 1, 2, 3, 4]


def test_no_word_lost_or_duplicated(tmp_path: Path) -> None:
    pages = parse(text_pdf(str(tmp_path / "words.pdf")))
    chunks = chunk("doc-1", pages)
    for page in pages:
        words = [word for c in chunks if c.page == page.number for word in c.text.split()]
        assert words == page.text.split()


def test_chunk_text_stays_inside_its_page(tmp_path: Path) -> None:
    pages = parse(text_pdf(str(tmp_path / "inside.pdf")))
    chunks = chunk("doc-1", pages)
    by_number = {page.number: page.text for page in pages}
    for item in chunks:
        assert item.page is not None
        assert item.text in by_number[item.page]


def test_document_id_propagates(tmp_path: Path) -> None:
    chunks = chunk("doc-42", parse(text_pdf(str(tmp_path / "id.pdf"))))
    assert all(c.document_id == "doc-42" for c in chunks)


def test_long_page_splits_under_budget() -> None:
    lines = [f"Sentence {index} about budget rules." for index in range(80)]
    pages = [Page(number=1, text="Long slide\n" + "\n".join(lines))]
    chunks = chunk("doc-1", pages)
    assert len(chunks) > 1
    assert all(estimate_tokens(c.text) <= CHUNK_TARGET_TOKENS + OVERLAP_TOKENS for c in chunks)
    assert chunks[0].text.startswith("Long slide")
    assert len(chunks[0].text.splitlines()) > 1
    assert all(c.page == 1 for c in chunks)


def test_dense_single_paragraph_loses_no_words() -> None:
    sentences = " ".join(f"Sentence {index} about the budget." for index in range(300))
    pages = [Page(number=1, text=sentences)]
    chunks = chunk("doc-1", pages)
    assert len(chunks) > 1
    assert all(estimate_tokens(c.text) <= CHUNK_TARGET_TOKENS + OVERLAP_TOKENS for c in chunks)
    assert set(" ".join(c.text for c in chunks).split()) == set(sentences.split())


def test_short_tail_is_absorbed() -> None:
    near_budget = "a" * (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN - 2)
    pages = [Page(number=1, text=f"{near_budget}\n\nTotal: 5m")]
    chunks = chunk("doc-1", pages)
    assert len(chunks) == 1
    assert "Total: 5m" in chunks[0].text


def test_absorbed_chunk_is_still_inside_its_page() -> None:
    near_budget = "a" * (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN - 2)
    text = f"{near_budget}\n\nTotal: 5m"
    chunks = chunk("doc-1", [Page(number=1, text=text)])
    assert all(c.text in text for c in chunks)


def test_short_leading_piece_is_kept() -> None:
    near_budget = "a" * (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN - 2)
    pages = [Page(number=1, text=f"Total: 5m\n\n{near_budget}")]
    chunks = chunk("doc-1", pages)
    assert len(chunks) == 2
    assert chunks[0].text == "Total: 5m"


def test_absorption_never_crosses_a_page() -> None:
    near_budget = "a" * (CHUNK_TARGET_TOKENS * CHARS_PER_TOKEN - 2)
    pages = [
        Page(number=1, text=f"{near_budget}\n\nmore text on page one"),
        Page(number=2, text="z" * 10 + "\n\nTotal: 5m"),
    ]
    chunks = chunk("doc-1", pages)
    assert [c.page for c in chunks if "Total: 5m" in c.text] == [2]


def test_near_empty_divider_is_its_own_chunk(tmp_path: Path) -> None:
    chunks = chunk("doc-1", parse(near_empty_pdf(str(tmp_path / "near-empty.pdf"))))
    assert [c.page for c in chunks] == [1, 2]
    assert "Thank you" in chunks[1].text


def test_small_but_real_slide_does_not_merge() -> None:
    pages = [
        Page(number=1, text=" ".join(["budget"] * 39)),
        Page(number=2, text=" ".join(["budget"] * 13)),
    ]
    chunks = chunk("doc-1", pages)
    assert [c.page for c in chunks] == [1, 2]


def test_a_short_section_does_not_merge_into_the_previous_one() -> None:
    chunks = chunk(
        "doc-1",
        [
            Section(number=1, heading_path="1. Budget", text="word " * 40),
            Section(number=2, heading_path="2. Deadline", text="31 March 2027."),
        ],
    )
    assert [c.section for c in chunks] == ["1. Budget", "2. Deadline"]
    assert not any("Deadline" in c.text for c in chunks if c.section == "1. Budget")


def test_a_short_sheet_block_does_not_fold_into_the_previous_one() -> None:
    chunks = chunk(
        "doc-1",
        [
            Section(
                number=1,
                heading_path="Budget",
                text="[Budget, rows 2-2]\nItem | 10",
                sheet="Budget",
                row=2,
            ),
            Section(
                number=2,
                heading_path="Fees",
                text="[Fees, rows 2-2]\nFee | 5",
                sheet="Fees",
                row=2,
            ),
        ],
    )
    assert len(chunks) == 2
    assert chunks[1].sheet == "Fees"


def test_a_sheet_block_over_the_budget_repeats_its_header_in_every_chunk() -> None:
    header = "[Budget, rows 2-2]\nItem | Note"
    row = "Laptop | " + " ".join(["word"] * 900)
    chunks = chunk(
        "doc-1",
        [Section(number=1, text=f"{header}\n{row}", sheet="Budget", row=2, header=header)],
    )
    assert len(chunks) > 1
    assert all(c.text.startswith(header + "\n") for c in chunks)
    assert all(estimate_tokens(c.text) <= CHUNK_TARGET_TOKENS + OVERLAP_TOKENS for c in chunks)
    bodies = [c.text.removeprefix(header + "\n") for c in chunks]
    assert bodies[0].startswith("Laptop | word")
    assert set(" ".join(bodies).split()) == set(row.split())
    assert all(header not in body for body in bodies)
    assert all(c.sheet == "Budget" and c.row == 2 for c in chunks)


def test_a_header_is_not_repeated_when_the_block_fits() -> None:
    header = "[Budget, rows 2-2]\nItem | Note"
    chunks = chunk(
        "doc-1",
        [Section(number=1, text=f"{header}\nLaptop | 10", sheet="Budget", row=2, header=header)],
    )
    assert [c.text for c in chunks] == [f"{header}\nLaptop | 10"]


def test_empty_page_produces_no_chunk() -> None:
    pages = [Page(number=1, text="Only slide here."), Page(number=2, text="")]
    chunks = chunk("doc-1", pages)
    assert [c.page for c in chunks] == [1]


def test_step_sets_chunks_on_the_context(tmp_path: Path) -> None:
    ctx = Context(document_id="doc-1", path=text_pdf(str(tmp_path / "context.pdf")))
    ctx.pages = list[Page | Section](parse(ctx.path))
    out = ChunkStep().run(ctx)
    assert out.chunks
    assert all(c.document_id == "doc-1" for c in out.chunks)


def test_chunk_questions_in_scope() -> None:
    assert len(QUESTIONS) == 10
    assert all(question.strip() for question in QUESTIONS)
