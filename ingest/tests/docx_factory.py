"""Synthetic DOCX documents for the parser tests, built in memory (no binary in git).

#64 owns the committed `fixtures/public` files; this factory keeps the unit tests independent of
them, the same way `pdf_factory.py` does for PDFs.
"""

from __future__ import annotations

import base64
from io import BytesIO

from docx import Document
from docx.document import Document as DocumentObject
from docx.oxml import OxmlElement
from docx.shared import Inches

# A 1x1 PNG, so a picture can be added without a Pillow dependency.
_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1ZkAAAAASUVORK5CYII="
)


def _save(document: DocumentObject) -> BytesIO:
    stream = BytesIO()
    document.save(stream)
    stream.seek(0)
    return stream


def _picture(document: DocumentObject) -> None:
    document.add_paragraph().add_run().add_picture(BytesIO(_PNG), width=Inches(1))


def _table(document: DocumentObject) -> None:
    table = document.add_table(rows=2, cols=3)
    rows = (("Month", "Owner", "Amount"), ("March", "Linh", "1500"))
    for row_index, row in enumerate(rows):
        for column_index, value in enumerate(row):
            table.cell(row_index, column_index).text = value


def two_headings_docx() -> BytesIO:
    document = Document()
    document.add_heading("1. Budget rules", level=1)
    document.add_paragraph("Every purchase above two hundred thousand dong needs a signature.")
    document.add_heading("1.1 Approval flow", level=2)
    document.add_paragraph("The treasurer signs, then the folder goes to the audit.")
    document.add_heading("2. Events", level=1)
    document.add_paragraph("The event budget is approved in September.")
    return _save(document)


def table_docx() -> BytesIO:
    document = Document()
    document.add_paragraph("Before the table.")
    document.add_paragraph("Table 1: Spending by month").style = document.styles["Caption"]
    _table(document)
    document.add_paragraph("After the table.")
    return _save(document)


def caption_below_table_docx() -> BytesIO:
    document = Document()
    document.add_paragraph("Before the table.")
    _table(document)
    document.add_paragraph("Table 1: Spending by month").style = document.styles["Caption"]
    document.add_paragraph("After the table.")
    return _save(document)


def content_control_docx() -> BytesIO:
    document = Document()
    paragraph = document.add_paragraph("Inside the content control.")
    parent = paragraph._p.getparent()
    assert parent is not None
    index = parent.index(paragraph._p)
    parent.remove(paragraph._p)
    sdt = OxmlElement("w:sdt")
    content = OxmlElement("w:sdtContent")
    sdt.append(content)
    content.append(paragraph._p)
    parent.insert(index, sdt)
    return _save(document)


def merged_header_docx() -> BytesIO:
    document = Document()
    document.add_paragraph("Before.")
    table = document.add_table(rows=2, cols=2)
    merged = table.cell(0, 0).merge(table.cell(0, 1))
    merged.text = "Merged title"
    table.cell(1, 0).text = "March"
    table.cell(1, 1).text = "1500"
    return _save(document)


def images_in_heading_and_table_docx() -> BytesIO:
    document = Document()
    heading = document.add_heading("A", level=1)
    heading.add_run().add_picture(BytesIO(_PNG), width=Inches(1))
    document.add_paragraph("Text under A.")
    table = document.add_table(rows=1, cols=1)
    table.cell(0, 0).paragraphs[0].add_run().add_picture(BytesIO(_PNG), width=Inches(1))
    document.add_heading("B", level=1)
    document.add_paragraph("Text under B.")
    return _save(document)


def header_docx() -> BytesIO:
    document = Document()
    document.sections[0].header.paragraphs[0].text = "Finthropic Club — internal"
    document.add_heading("1. Budget rules", level=1)
    document.add_paragraph("Body text.")
    return _save(document)


def images_docx() -> BytesIO:
    document = Document()
    document.add_heading("A", level=1)
    document.add_paragraph("Text under A.")
    _picture(document)
    document.add_heading("B", level=1)
    document.add_paragraph("Text under B.")
    return _save(document)


def vietnamese_docx() -> BytesIO:
    document = Document()
    document.add_heading("1. Budget rules", level=1)
    document.add_paragraph("Phí tham dự là 120 nghìn đồng")
    return _save(document)


def keycap_social_post_docx() -> BytesIO:
    document = Document()
    document.add_heading("Round 1\ufe0f\u20e3 : Idea Proposal", level=2)
    document.add_paragraph("Link: https://example.org/1\nText: S O U R C E\nMedia: picture")
    return _save(document)


def nfd_letter_spaced_docx() -> BytesIO:
    document = Document()
    document.add_heading("P H I\u0301  T H A M", level=1)
    document.add_paragraph("Noi dung")
    return _save(document)


def empty_docx() -> BytesIO:
    return _save(Document())


def headings_docx() -> BytesIO:
    """The committed `fixtures/public/headings.docx`, built with the same steps."""
    document = Document()
    header = document.sections[0].header.paragraphs[0]
    header.text = "Finthropic Club — internal (repeats on every page)"
    document.add_heading("1. Budget rules", level=1)
    document.add_paragraph("Every purchase above two hundred thousand dong needs a signature.")
    document.add_heading("1.1 Approval flow", level=2)
    document.add_paragraph("The treasurer signs, then the folder goes to the audit.")
    document.add_paragraph("Table 1: Spending by month").style = document.styles["Caption"]
    _table(document)
    document.add_heading("2. Events", level=1)
    document.add_paragraph("Phí tham dự là 120 nghìn đồng cho mỗi thành viên.")
    _picture(document)
    return _save(document)
