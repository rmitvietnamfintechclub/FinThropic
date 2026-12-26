"""Read a supported file: PDF page by page, or DOCX section by section.

For a PDF, two passes: the first reads every line and counts on how many pages it appears, the
second drops the lines that only decorate the deck (running footers and bare page numbers) and
builds the pages. `number` is always the position in the file, never the number printed on the
slide. A DOCX is read by `parse_docx`, which keeps the section heading path.
"""

from __future__ import annotations

import csv
import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any
from zipfile import BadZipFile

import pymupdf
from docx.opc.exceptions import PackageNotFoundError
from openpyxl.utils.exceptions import InvalidFileException

from cleaning import clean_pages
from config import (
    MAX_REPEATED_LINE_WORDS,
    MIN_PAGES_FOR_REPEAT_RULE,
    OCR_BELOW_LETTERS,
    OCR_DPI,
    OCR_MIN_GAIN,
)
from models.chunk import Context, Page, Section
from steps.parse_docx import parse_docx
from steps.parse_sheet import parse_sheet

PAGE_NUMBER = re.compile(
    r"^\s*(?:page\s*)?[-\u2013\u2014/ ]*(\d{1,4})\s*(?:/\s*\d{1,4})?\s*$",
    re.IGNORECASE,
)
_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_OOXML_SUFFIXES = {".docx", ".xlsx"}


class ParserError(Exception):
    """A file could not be parsed into pages or sections."""


class NoReadableTextError(ParserError):
    """The PDF has no text layer at all: scanned images only."""


class OcrUnavailableError(ParserError):
    """A page has no text of its own and this machine cannot read it from its picture."""


class PdfParseError(ParserError):
    """The file cannot be read as a PDF."""


class CorruptFile(ParserError):  # noqa: N818 - the name comes from the issue's taxonomy
    """The file is not the document its suffix promises."""


class PasswordProtected(ParserError):  # noqa: N818 - the name comes from the issue's taxonomy
    """The file is encrypted and needs a password."""


class UnsupportedFileTypeError(ParserError):
    """The worker only reads PDF, DOCX, XLSX and CSV today."""


def _norm(line: str) -> str:
    """Fold a line so the same footer compares equal on every page."""
    return " ".join(unicodedata.normalize("NFKC", line).casefold().split())


def _page_number(line: str) -> int | None:
    match = PAGE_NUMBER.match(line)
    return int(match.group(1)) if match else None


def _edge_indexes(lines: list[str]) -> set[int]:
    """Indexes of the first and last non-empty lines: where a page number can live."""
    filled = [index for index, line in enumerate(lines) if line.strip()]
    if not filled:
        return set()
    return {filled[0]} if len(filled) == 1 else {filled[0], filled[-1]}


def _precheck(path: str) -> None:
    """Reject an empty or password-protected file before a library guesses."""
    if Path(path).stat().st_size == 0:
        raise CorruptFile("the file is empty")
    if Path(path).suffix.lower() in _OOXML_SUFFIXES:
        with open(path, "rb") as handle:
            if handle.read(8) == _OLE_MAGIC:
                raise PasswordProtected("the file is password protected or in an old Office format")


def read_raw_pages(path: str) -> list[tuple[int, list[str], int]]:
    """The only place that touches PyMuPDF: one type ignore per untyped call."""
    try:
        doc = pymupdf.open(path)  # type: ignore[no-untyped-call]
    except Exception as exc:  # noqa: BLE001 - every pymupdf failure is a parse failure
        raise PdfParseError(f"cannot read pdf: {exc}") from exc
    raw: list[tuple[int, list[str], int]] = []
    with doc:
        if doc.needs_pass:
            raise PasswordProtected("the file is password protected")
        for index in range(doc.page_count):
            page = doc.load_page(index)  # type: ignore[no-untyped-call]
            lines = _block_lines(page.get_text("blocks", sort=False))
            images = len(page.get_images(full=True))
            letters = _letters(lines)
            if letters < OCR_BELOW_LETTERS and (images or page.get_cdrawings()):
                read = _block_lines(_ocr_blocks(page))
                # Slides with a short title and a logo keep their own exact text.
                if _letters(read) > 2 * letters + OCR_MIN_GAIN:
                    lines = read
            raw.append((index + 1, lines, images))
    return raw


def _block_lines(blocks: list[Any]) -> list[str]:
    lines: list[str] = []
    for block in blocks:
        if block[6] != 0:
            continue
        block_lines = str(block[4]).splitlines()
        if not any(line.strip() for line in block_lines):
            continue
        if lines:
            lines.append("")
        lines.extend(block_lines)
    return lines


def _letters(lines: list[str]) -> int:
    return sum(char.isalpha() for line in lines for char in line)


def _ocr_blocks(page: Any) -> list[Any]:
    """Read a page whose words are pictures or shapes, as "Print to PDF" saves them (ADR 0043)."""
    try:
        text_page = page.get_textpage_ocr(language="vie+eng", dpi=OCR_DPI, full=True)
    except Exception as exc:  # noqa: BLE001 - pymupdf raises plain RuntimeError
        # Never skip it quietly: the file would be ready, and nothing in it could be found.
        raise OcrUnavailableError(
            f"a page needs OCR (Tesseract with English and Vietnamese) and it failed: {exc}"
        ) from exc
    blocks: list[Any] = page.get_text("blocks", sort=False, textpage=text_page)
    return blocks


def parse(path: str) -> list[Page]:
    """Turn the file into pages, dropping running footers and bare page numbers."""
    raw = read_raw_pages(path)

    total = len(raw)
    seen: Counter[str] = Counter()
    for _, lines, _ in raw:
        for key in {_norm(line) for line in lines if line.strip()}:
            seen[key] += 1
    repeated = {
        key
        for key, count in seen.items()
        if total >= MIN_PAGES_FOR_REPEAT_RULE
        and count > total / 2
        and len(key.split()) <= MAX_REPEATED_LINE_WORDS
    }

    gaps: Counter[int] = Counter()
    for number, lines, _ in raw:
        for index in _edge_indexes(lines):
            printed = _page_number(lines[index])
            if printed is not None:
                gaps[printed - number] += 1
    shared_gaps = {
        gap
        for gap, count in gaps.items()
        if total >= MIN_PAGES_FOR_REPEAT_RULE and count > total / 2
    }

    pages: list[Page] = []
    for number, lines, images in raw:
        edges = _edge_indexes(lines)
        kept: list[str] = []
        for index, line in enumerate(lines):
            if not line.strip():
                if kept and kept[-1] != "":
                    kept.append("")
                continue
            if _norm(line) in repeated:
                continue
            if index in edges:
                printed = _page_number(line)
                if printed is not None and (printed == number or printed - number in shared_gaps):
                    continue
            kept.append(line)
        while kept and kept[-1] == "":
            kept.pop()
        pages.append(Page(number=number, text="\n".join(kept), image_count=images))

    pages = clean_pages(pages, path)
    if not any(page.text.strip() for page in pages):
        raise NoReadableTextError("no readable text")
    return pages


def parse_any(path: str) -> Sequence[Page | Section]:
    """Dispatch by suffix, naming the reason: corrupt, protected, empty or unsupported."""
    _precheck(path)
    suffix = Path(path).suffix.lower()
    if suffix == ".pdf":
        return parse(path)
    if suffix == ".docx":
        try:
            return parse_docx(path)
        except (PackageNotFoundError, KeyError, BadZipFile, ValueError) as exc:
            raise CorruptFile("the file is not a valid DOCX") from exc
    if suffix == ".xlsx":
        try:
            return parse_sheet(path)
        except (BadZipFile, InvalidFileException, KeyError, ValueError) as exc:
            raise CorruptFile("the file is not a valid XLSX") from exc
    if suffix == ".csv":
        try:
            return parse_sheet(path)
        except UnicodeDecodeError as exc:
            raise CorruptFile("the CSV is not valid UTF-8") from exc
        except csv.Error as exc:
            raise CorruptFile("the CSV is malformed") from exc
    raise UnsupportedFileTypeError(f"unsupported file type: {suffix or '(none)'}")


class ParseStep:
    name = "parse"

    def run(self, ctx: Context) -> Context:
        ctx.pages = list(parse_any(ctx.path))
        return ctx
