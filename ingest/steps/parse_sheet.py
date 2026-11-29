"""Read XLSX and CSV files as header-plus-rows blocks, keeping sheet and row."""

from __future__ import annotations

import csv
import io
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from config import (
    CHARS_PER_TOKEN,
    CHUNK_OVERLAP_RATIO,
    CHUNK_TARGET_TOKENS,
    SHEET_CELL_CHARS,
    SHEET_ROWS_PER_CHUNK,
)
from models.chunk import Section

_CSV_SNIFF_DELIMITERS = ",;\t"
_CSV_SNIFF_CHARS = 2048


def _cell(value: Any) -> str:
    return "" if value is None else str(value)[:SHEET_CELL_CHARS].strip()


def _row_line(cells: Sequence[str]) -> str:
    return " | ".join(cells).rstrip()


def _tokens(text: str) -> int:
    """Mirror steps.chunk.estimate_tokens without importing the chunker."""
    return -(-len(text) // CHARS_PER_TOKEN)


def _header_and_rows(rows: Iterable[tuple[int, Sequence[Any]]], sheet: str | None) -> list[Section]:
    filled = [(number, row) for number, row in rows if any(_cell(value) for value in row)]
    if not filled:
        return []
    header_line = _row_line([_cell(value) for value in filled[0][1]])
    body = filled[1:]

    def block_text(group: list[tuple[int, Sequence[Any]]]) -> str:
        first_row = group[0][0]
        last_row = group[-1][0]
        label = f"[{sheet or 'CSV'}, rows {first_row}-{last_row}]"
        lines = [label, header_line]
        lines.extend(_row_line([_cell(value) for value in row]) for _, row in group)
        return "\n".join(lines)

    # Keep blocks under the chunk budget, with the overlap headroom left spare. Do not import
    # steps.chunk from the parser: this one-line formula mirrors it.
    budget = CHUNK_TARGET_TOKENS - int(CHUNK_TARGET_TOKENS * CHUNK_OVERLAP_RATIO)
    groups: list[list[tuple[int, Sequence[Any]]]] = []
    current: list[tuple[int, Sequence[Any]]] = []
    for item in body:
        candidate = [*current, item]
        if current and (
            len(candidate) > SHEET_ROWS_PER_CHUNK or _tokens(block_text(candidate)) > budget
        ):
            groups.append(current)
            current = [item]
        else:
            current = candidate
    if current:
        groups.append(current)

    blocks: list[Section] = []
    for group in groups:
        first_row = group[0][0]
        blocks.append(
            Section(
                number=len(blocks) + 1,
                text=block_text(group),
                sheet=sheet,
                row=first_row,
            )
        )
    return blocks


def _values_with_formulas(
    values_sheet: Any, formula_sheet: Any | None
) -> list[tuple[int, Sequence[Any]]]:
    rows: list[tuple[int, Sequence[Any]]] = []
    if formula_sheet is None:
        for number, values in enumerate(values_sheet.iter_rows(values_only=True), start=1):
            rows.append((number, values))
        return rows
    values_rows = values_sheet.iter_rows(values_only=True)
    formula_rows = formula_sheet.iter_rows(values_only=True)
    for number, (values, formulas) in enumerate(
        zip(values_rows, formula_rows, strict=False), start=1
    ):
        cells = [
            formula if value is None and formula is not None else value
            for value, formula in zip(values, formulas, strict=False)
        ]
        rows.append((number, cells))
    return rows


def _parse_xlsx(path: str) -> list[Section]:
    values_book = load_workbook(path, data_only=True, read_only=True)
    formulas_book = load_workbook(path, data_only=False, read_only=True)
    try:
        formula_sheets = {sheet.title: sheet for sheet in formulas_book.worksheets}
        sections: list[Section] = []
        for sheet in values_book.worksheets:
            if sheet.sheet_state != "visible":
                continue
            rows = _values_with_formulas(sheet, formula_sheets.get(sheet.title))
            sections.extend(_header_and_rows(rows, sheet.title))
        return sections
    finally:
        values_book.close()
        formulas_book.close()


def _parse_csv(path: str) -> list[Section]:
    data = Path(path).read_bytes()
    encoding = "utf-8-sig" if data.startswith(b"\xef\xbb\xbf") else "utf-8"
    text = data.decode(encoding)
    sample = text[:_CSV_SNIFF_CHARS]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=_CSV_SNIFF_DELIMITERS)
        delimiter = dialect.delimiter
    except csv.Error:
        delimiter = ","
    rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
    return _header_and_rows(list(enumerate(rows, start=1)), None)


def parse_sheet(path: str) -> list[Section]:
    suffix = Path(path).suffix.lower()
    if suffix == ".csv":
        return _parse_csv(path)
    if suffix == ".xlsx":
        return _parse_xlsx(path)
    raise ValueError(f"not a spreadsheet: {suffix}")
