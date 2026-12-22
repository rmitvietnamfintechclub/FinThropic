"""Tests for issue #76: XLSX and CSV parsing with sheet and row."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pytest

from models.chunk import Chunk
from steps.chunk import chunk
from steps.parse import UnsupportedFileTypeError, parse_any
from steps.parse_sheet import parse_sheet
from tests.sheet_factory import (
    csv_comma_bom,
    csv_semicolon_text,
    empty_row_xlsx,
    formula_xlsx,
    hidden_sheet_xlsx,
    long_cell_xlsx,
    long_rows_xlsx,
    many_rows_xlsx,
    merged_xlsx,
    one_row_sheet_xlsx,
    two_sheets_xlsx,
    vietnamese_xlsx,
)
from tests.test_store import _missing_columns, columns_from_migrations

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"


def _write(tmp_path: Path, stream: BytesIO, name: str) -> str:
    path = tmp_path / name
    path.write_bytes(stream.getvalue())
    return str(path)


def _write_bytes(tmp_path: Path, data: bytes, name: str) -> str:
    path = tmp_path / name
    path.write_bytes(data)
    return str(path)


def test_two_sheets_become_blocks_with_their_sheet_names(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, two_sheets_xlsx(), "two.xlsx"))
    assert [block.sheet for block in blocks] == ["Budget", "Events"]


def test_sheet_with_one_row_keeps_its_text_and_row(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, one_row_sheet_xlsx(), "notice.xlsx"))
    assert [(block.sheet, block.row) for block in blocks] == [("Members", 2), ("Notice", 3)]
    assert blocks[1].text == "[Notice, rows 3-3]\nThe office is closed on Friday"


def test_header_is_repeated_in_every_block(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, many_rows_xlsx(), "many.xlsx"))
    assert len(blocks) == 3
    assert all(block.text.splitlines()[1] == "Item | Owner | Amount" for block in blocks)


def test_block_records_the_first_row_of_its_group(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, many_rows_xlsx(), "rows.xlsx"))
    assert [block.row for block in blocks] == [2, 22, 42]


def test_long_rows_are_split_into_blocks_with_header_and_true_rows(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, long_rows_xlsx(), "long-rows.xlsx"))
    assert len(blocks) > 1
    assert all("Item | Owner | Note" in block.text for block in blocks)
    assert all(block.text.startswith(f"[Budget, rows {block.row}-") for block in blocks)
    assert len({block.row for block in blocks}) > 1
    chunks = chunk("doc", blocks)
    assert len(chunks) == len(blocks)
    assert all("Item | Owner | Note" in item.text for item in chunks)
    assert len({item.row for item in chunks}) > 1


def test_a_row_wider_than_the_budget_keeps_its_header_in_every_chunk(tmp_path: Path) -> None:
    """Issue #76: "repeat the header row in every chunk", also when one row alone is too large."""
    cell = "a" * 900
    wide_row = ",".join([cell] * 4)
    data = f"Item,N1,N2,N3,N4\nfirst,{wide_row}\nsecond,{wide_row}\n".encode()
    blocks = parse_sheet(_write_bytes(tmp_path, data, "wide.csv"))
    chunks = chunk("doc", blocks)
    assert len(chunks) > len(blocks)
    for item in chunks:
        label, header = item.text.splitlines()[:2]
        assert label == f"[CSV, rows {item.row}-{item.row}]"
        assert header == "Item | N1 | N2 | N3 | N4"
    assert sum(item.text.count(cell) for item in chunks) == 8


def test_hidden_sheet_is_skipped(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, hidden_sheet_xlsx(), "hidden.xlsx"))
    assert all(block.sheet != "Notes" for block in blocks)


def test_empty_rows_are_skipped(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, empty_row_xlsx(), "empty.xlsx"))
    assert all(line.strip() for block in blocks for line in block.text.splitlines())


def test_formula_without_a_cached_value_keeps_its_formula(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, formula_xlsx(), "formula.xlsx"))
    assert any("=SUM(B2:B3)" in block.text for block in blocks)


def test_merged_cell_does_not_invent_values(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, merged_xlsx(), "merged.xlsx"))
    assert sum(block.text.count("Merged note") for block in blocks) == 1


def test_long_cell_is_capped(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, long_cell_xlsx(), "long.xlsx"))
    assert "x" * 1000 in blocks[0].text
    assert "x" * 1001 not in blocks[0].text


def test_csv_with_bom_and_commas(tmp_path: Path) -> None:
    blocks = parse_sheet(_write_bytes(tmp_path, csv_comma_bom(), "events.csv"))
    assert "Kickoff | 2026-03-01" in blocks[0].text


def test_csv_with_semicolons(tmp_path: Path) -> None:
    path = _write_bytes(tmp_path, csv_semicolon_text().encode("utf-8"), "semi.csv")
    blocks = parse_sheet(path)
    assert "Kickoff | 2026-03-01" in blocks[0].text


def test_vietnamese_text_survives(tmp_path: Path) -> None:
    xlsx_blocks = parse_sheet(_write(tmp_path, vietnamese_xlsx(), "vi.xlsx"))
    csv_blocks = parse_sheet(_write_bytes(tmp_path, csv_comma_bom(), "vi.csv"))
    assert "Phí tham dự là 120 nghìn" in xlsx_blocks[0].text
    assert "Phí tham dự là 120 nghìn" in csv_blocks[0].text


def test_csv_has_no_sheet_but_has_rows(tmp_path: Path) -> None:
    blocks = parse_sheet(_write_bytes(tmp_path, csv_comma_bom(), "nosheet.csv"))
    assert blocks[0].sheet is None
    assert blocks[0].row == 2
    assert blocks[0].text.startswith("[CSV, rows 2-3]")


def test_empty_cells_keep_their_position(tmp_path: Path) -> None:
    blocks = parse_sheet(_write_bytes(tmp_path, b"Name,Q1,Q2\n,100,200\n", "empty-cell.csv"))
    lines = blocks[0].text.splitlines()
    assert " | 100 | 200" in lines
    assert not any(line.startswith("100") for line in lines)


def test_chunks_carry_sheet_and_row(tmp_path: Path) -> None:
    blocks = parse_sheet(_write(tmp_path, two_sheets_xlsx(), "chunks.xlsx"))
    chunks = chunk("doc-1", blocks)
    assert [item.sheet for item in chunks] == ["Budget", "Events"]
    assert [item.row for item in chunks] == [2, 2]
    assert all(item.page is None for item in chunks)
    assert all(item.section is None for item in chunks)


def test_cleaning_keeps_table_rows_intact_and_cleans_cells(tmp_path: Path) -> None:
    data = "Name,Q1,Q2\n,100,200\nRound 1\ufe0f\u20e3,S O U R C E,5\n".encode()
    blocks = parse_sheet(_write_bytes(tmp_path, data, "clean.csv"))
    assert blocks[0].text.splitlines() == [
        "[CSV, rows 2-3]",
        "Name | Q1 | Q2",
        " | 100 | 200",
        "Round 1 | S O U R C E | 5",
    ]


def test_cleaned_header_remains_the_prefix_of_block_text(tmp_path: Path) -> None:
    blocks = parse_sheet(_write_bytes(tmp_path, b"S O U R C E\n1\n2\n", "prefix.csv"))
    block = blocks[0]
    assert block.header == "[CSV, rows 2-3]\nSOURCE"
    assert block.text == "[CSV, rows 2-3]\nSOURCE\n1\n2"
    assert block.text.removeprefix(block.header) == "\n1\n2"


def test_dispatch_reads_xlsx_and_csv(tmp_path: Path) -> None:
    xlsx_units = parse_any(_write(tmp_path, two_sheets_xlsx(), "dispatch.xlsx"))
    csv_units = parse_any(_write_bytes(tmp_path, csv_comma_bom(), "dispatch.csv"))
    assert len(xlsx_units) == 2
    assert len(csv_units) == 1
    with pytest.raises(UnsupportedFileTypeError, match=r"unsupported file type: \.doc"):
        parse_any(_write_bytes(tmp_path, b"legacy", "x.doc"))


def test_contract_still_passes() -> None:
    columns = columns_from_migrations(MIGRATIONS, "chunks")
    assert _missing_columns(Chunk, columns) == []
