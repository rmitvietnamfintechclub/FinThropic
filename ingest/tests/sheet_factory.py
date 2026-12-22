"""Synthetic XLSX workbooks and CSV text for the spreadsheet parser tests."""

from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook
from openpyxl.worksheet.worksheet import Worksheet


def _save(workbook: Workbook) -> BytesIO:
    stream = BytesIO()
    workbook.save(stream)
    stream.seek(0)
    return stream


def _first_sheet(workbook: Workbook, title: str) -> Worksheet:
    sheet = workbook.worksheets[0]
    sheet.title = title
    return sheet


def two_sheets_xlsx() -> BytesIO:
    workbook = Workbook()
    budget = _first_sheet(workbook, "Budget")
    budget.append(["Item", "Owner", "Amount"])
    budget.append(["Office supplies", "Linh", 1500])
    events = workbook.create_sheet("Events")
    events.append(["Event", "Date"])
    events.append(["Kickoff", "2026-03-01"])
    return _save(workbook)


def one_row_sheet_xlsx() -> BytesIO:
    workbook = Workbook()
    members = _first_sheet(workbook, "Members")
    members.append(["Name", "Team"])
    members.append(["Linh", "Design"])
    notice = workbook.create_sheet("Notice")
    notice.cell(row=3, column=1, value="The office is closed on Friday")
    workbook.create_sheet("Empty")
    return _save(workbook)


def many_rows_xlsx(rows: int = 45) -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Owner", "Amount"])
    for index in range(1, rows + 1):
        sheet.append([f"Item {index}", "Linh", index])
    return _save(workbook)


def long_rows_xlsx(rows: int = 20) -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Owner", "Note"])
    for index in range(1, rows + 1):
        sheet.append([f"Item {index}", "Linh", "x" * 90])
    return _save(workbook)


def hidden_sheet_xlsx() -> BytesIO:
    workbook = Workbook()
    budget = _first_sheet(workbook, "Budget")
    budget.append(["Item", "Amount"])
    budget.append(["Visible", 1])
    notes = workbook.create_sheet("Notes")
    notes.append(["Hidden", "value"])
    notes.sheet_state = "hidden"
    return _save(workbook)


def empty_row_xlsx() -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Amount"])
    sheet.append(["One", 1])
    sheet.append([None, None])
    sheet.append(["Two", 2])
    return _save(workbook)


def formula_xlsx() -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Amount"])
    sheet.append(["One", 100])
    sheet.append(["Two", 120])
    sheet.append(["Total", "=SUM(B2:B3)"])
    return _save(workbook)


def merged_xlsx() -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Amount"])
    sheet.append(["One", 1])
    sheet.append(["Two", 2])
    sheet.merge_cells("A5:B5")
    sheet["A5"] = "Merged note"
    return _save(workbook)


def long_cell_xlsx() -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Note"])
    sheet.append(["Long", "x" * 5000])
    return _save(workbook)


def vietnamese_xlsx() -> BytesIO:
    workbook = Workbook()
    sheet = _first_sheet(workbook, "Budget")
    sheet.append(["Item", "Amount"])
    sheet.append(["Phí tham dự là 120 nghìn", 120])
    return _save(workbook)


def budget_fixture_xlsx() -> BytesIO:
    """The committed budget fixture: two sheets, hidden sheet, merged cell, formula."""
    workbook = Workbook()
    budget = _first_sheet(workbook, "Budget")
    budget.append(["Item", "Owner", "Amount"])
    for index in range(1, 26):
        if index == 13:
            budget.append(["Phí tham dự là 120 nghìn", "Linh", 120])
        else:
            budget.append([f"Item {index}", "Linh", index * 10])
    budget.append(["Total", "", "=SUM(C2:C26)"])
    budget.merge_cells("A29:B29")
    budget["A29"] = "Merged note"
    events = workbook.create_sheet("Events")
    events.append(["Event", "Date"])
    events.append(["Kickoff", "2026-03-01"])
    events.append(["Phí tham dự là 120 nghìn", "2026-04-01"])
    notes = workbook.create_sheet("Notes")
    notes.append(["internal only"])
    notes.sheet_state = "hidden"
    return _save(workbook)


def csv_comma_text() -> str:
    return "Event,Date\nKickoff,2026-03-01\nPhí tham dự là 120 nghìn,2026-04-01\n"


def csv_semicolon_text() -> str:
    return "Event;Date\nKickoff;2026-03-01\nPhí tham dự;2026-04-01\n"


def csv_comma_bom() -> bytes:
    return b"\xef\xbb\xbf" + csv_comma_text().encode("utf-8")
