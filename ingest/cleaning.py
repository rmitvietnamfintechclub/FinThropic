"""Clean extracted text before chunking so cited passages stay readable (#455).

The first pass still removes the control bytes that PostgreSQL text columns reject: a NUL
byte in a `text` column fails the whole insert with `invalid byte sequence for encoding
"UTF8": 0x00`, losing an otherwise good document. XML-based formats cannot carry a NUL at all
(python-docx and openpyxl both refuse to write one), so in practice the byte arrives from PDF
extraction or raw CSV bytes. The same removal covers the neighbouring C0 controls, keeping tab,
newline and carriage return so layout survives and replacing the rest with a space so word
boundaries survive ("beta\\x00gamma" becomes "beta gamma", never "betagamma").

The later passes normalize Unicode to NFC (so Vietnamese combining marks form single letters
before letter matching, ADR 0024), turn keycap number emojis into ASCII digits, optionally join
wrapped PDF lines within a block, and join runs of spaced-out single letters such as
`S O U R C E`. Lines containing `" | "` are table rows: they only receive the first three
passes, preserving the #456 table contract and leading empty cells.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import Sequence
from dataclasses import replace

from models.chunk import Page, Section

log = logging.getLogger("ingest")

# C0 controls except \t (0x09), \n (0x0a) and \r (0x0d).
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")

# Keycap 0-9 with an optional variation selector, and the keycap ten emoji.
_NUMBER_EMOJI = re.compile(r"[0-9]\uFE0F?\u20E3|\U0001F51F")

# A line that already ends a sentence or introduces a list must not absorb the next line.
_SENTENCE_END = re.compile(r"""[.!?…:]["'”’)\]»]*$""")

# A line that starts a bullet or numbered/lettered item starts its own line.
_LIST_START = re.compile(r"^(?:[•◦▪▸→✓✔]\s*|[-–—*+]\s|\d{1,3}[.)]\s|\(\d{1,3}\)\s|[a-zA-Z][.)]\s)")

_SINGLE_LETTER = r"[^\W\d_]"
# Three or more single Unicode letters separated by single ASCII spaces, isolated from letters,
# digits and underscores on both sides. Two spaces break a run into word gaps.
_SPACED_LETTERS = re.compile(rf"(?<!\w)(?:{_SINGLE_LETTER} ){{2,}}{_SINGLE_LETTER}(?!\w)")
_LEADING_SPACES = re.compile(r"^ {2,}")
_TRAILING_SPACES = re.compile(r" {2,}$")


def _sanitise(text: str) -> tuple[str, int]:
    """Replace control bytes with spaces, and count how many were replaced."""
    return _CONTROL.subn(" ", text)


def sanitise_text(text: str) -> str:
    """The text with its control bytes replaced by spaces."""
    return _sanitise(text)[0]


def _number_emoji(match: re.Match[str]) -> str:
    value = match.group(0)
    return "10" if value == "\U0001f51f" else value[0]


def _join_wrapped_lines(lines: list[str]) -> list[str]:
    """Join wrapped PDF lines inside a block, keeping paragraphs, lists and tables apart."""
    joined: list[str] = []
    for line in lines:
        if not joined:
            joined.append(line)
            continue
        previous = joined[-1]
        if (
            not previous.strip()
            or not line.strip()
            or " | " in previous
            or " | " in line
            or _SENTENCE_END.search(previous.rstrip())
            or _LIST_START.match(line.lstrip())
        ):
            joined.append(line)
        else:
            joined[-1] = f"{previous.rstrip()} {line.lstrip()}"
    return joined


def _join_spaced_letters(line: str) -> str:
    """Join runs like `S O U R C E` on non-table lines, collapsing adjacent 2+ space gaps."""
    if " | " in line:
        return line
    matches = list(_SPACED_LETTERS.finditer(line))
    if not matches:
        return line
    parts: list[str] = []
    cursor = 0
    for index, match in enumerate(matches):
        gap = line[cursor : match.start()]
        if index == 0:
            gap = _TRAILING_SPACES.sub(" ", gap)
        else:
            gap = _LEADING_SPACES.sub(" ", gap)
            gap = _TRAILING_SPACES.sub(" ", gap)
        parts.append(gap)
        parts.append(match.group(0).replace(" ", ""))
        cursor = match.end()
    tail = _LEADING_SPACES.sub(" ", line[cursor:])
    parts.append(tail)
    return "".join(parts)


def _clean(text: str, *, join_lines: bool) -> tuple[str, int]:
    """Run the five passes on one field and return it with its control-byte count."""
    text, count = _sanitise(text)
    text = unicodedata.normalize("NFC", text)
    text = _NUMBER_EMOJI.sub(_number_emoji, text)
    lines = text.split("\n")
    if join_lines:
        lines = _join_wrapped_lines(lines)
    return "\n".join(_join_spaced_letters(line) for line in lines), count


def clean_text(text: str, *, join_lines: bool = False) -> str:
    """Clean extracted text with the five passes listed at the top of this module (#455)."""
    return _clean(text, join_lines=join_lines)[0]


def _clean_optional(text: str | None) -> tuple[str | None, int]:
    """A label field: control bytes become spaces, and a label that was only
    control bytes carries no information, so it becomes None rather than " "."""
    if text is None:
        return None, 0
    cleaned, count = _clean(text, join_lines=False)
    return (None if not cleaned.strip() else cleaned), count


def _report(removed: int, source: str) -> None:
    if removed:
        log.warning("removed %d control byte(s) path=%s", removed, source)


def clean_pages(pages: Sequence[Page], source: str) -> list[Page]:
    """Clean every page's text; `source` is the file path for the log line."""
    cleaned: list[Page] = []
    removed = 0
    for page in pages:
        text, count = _clean(page.text, join_lines=True)
        removed += count
        cleaned.append(replace(page, text=text))
    _report(removed, source)
    return cleaned


def clean_sections(sections: Sequence[Section], source: str) -> list[Section]:
    """Clean every field a section can carry into a chunk, label or citation."""
    cleaned: list[Section] = []
    removed = 0
    for section in sections:
        text, count = _clean(section.text, join_lines=False)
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
