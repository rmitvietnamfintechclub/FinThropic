"""Remove the control bytes that PostgreSQL text columns reject.

A NUL byte that reaches a `text` column makes the whole insert fail with
`invalid byte sequence for encoding "UTF8": 0x00`, so the document is lost even
though the rest of it was fine. XML-based formats cannot carry a NUL at all
(python-docx and openpyxl both refuse to write one), so in practice the byte
arrives from PDF extraction or from raw CSV bytes.

The same removal covers the neighbouring C0 controls: tab, newline and carriage
return are kept because they carry layout, and everything else in C0 is replaced
with a space so that word boundaries survive ("beta\\x00gamma" becomes
"beta gamma", never "betagamma").
"""

from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from dataclasses import replace

from models.chunk import Page, Section

log = logging.getLogger("ingest")

# C0 controls except \t (0x09), \n (0x0a) and \r (0x0d).
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def _sanitise(text: str) -> tuple[str, int]:
    """Replace control bytes with spaces, and count how many were replaced."""
    return _CONTROL.subn(" ", text)


def sanitise_text(text: str) -> str:
    """The text with its control bytes replaced by spaces."""
    return _sanitise(text)[0]


def _clean_optional(text: str | None) -> tuple[str | None, int]:
    """A label field: control bytes become spaces, and a label that was only
    control bytes carries no information, so it becomes None rather than " "."""
    if text is None:
        return None, 0
    cleaned, count = _sanitise(text)
    return (None if not cleaned.strip() else cleaned), count


def _report(removed: int, source: str) -> None:
    if removed:
        log.warning("removed %d control byte(s) path=%s", removed, source)


def clean_pages(pages: Sequence[Page], source: str) -> list[Page]:
    """Clean every page's text; `source` is the file path for the log line."""
    cleaned: list[Page] = []
    removed = 0
    for page in pages:
        text, count = _sanitise(page.text)
        removed += count
        cleaned.append(replace(page, text=text))
    _report(removed, source)
    return cleaned


def clean_sections(sections: Sequence[Section], source: str) -> list[Section]:
    """Clean every field a section can carry into a chunk, label or citation."""
    cleaned: list[Section] = []
    removed = 0
    for section in sections:
        text, count = _sanitise(section.text)
        heading_path, heading_count = _clean_optional(section.heading_path)
        sheet, sheet_count = _clean_optional(section.sheet)
        header, header_count = _clean_optional(section.header)
        removed += count + heading_count + sheet_count + header_count
        cleaned.append(
            replace(
                section,
                text=text,
                heading_path=heading_path,
                sheet=sheet,
                header=header,
            )
        )
    _report(removed, source)
    return cleaned
