"""Read a DOCX in document order and keep the section heading path."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

from cleaning import clean_sections
from models.chunk import Section

_WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_HEADING = "Heading"


def _style_name(paragraph: Paragraph) -> str:
    """python-docx types `style` as Optional; a paragraph in practice always has one."""
    style = paragraph.style
    return style.name if style is not None else ""


def _heading_level(paragraph: Paragraph) -> int | None:
    name = _style_name(paragraph)
    if not name.startswith(_HEADING):
        return None
    suffix = name.removeprefix(_HEADING).strip()
    return int(suffix) if suffix.isdigit() else 1


def _drawings(paragraph: Paragraph) -> int:
    return len(paragraph._p.findall(f".//{_WORD}drawing"))


def _table_lines(table: Table) -> tuple[list[str], int]:
    lines: list[str] = []
    images = 0
    for row in table.rows:
        cells: list[str] = []
        previous_tc: object | None = None
        for cell in row.cells:
            if previous_tc is not None and cell._tc is previous_tc:
                continue
            previous_tc = cell._tc
            cells.append(cell.text.strip())
            for paragraph in cell.paragraphs:
                images += _drawings(paragraph)
        lines.append(" | ".join(cells))
    return lines, images


def parse_docx(path: str) -> list[Section]:
    document = Document(path)
    sections: list[Section] = []
    stack: list[tuple[int, str]] = []
    lines: list[str] = []
    images = 0

    def flush() -> None:
        nonlocal lines, images
        text = "\n".join(line for line in lines if line.strip())
        if text:
            path_text = " > ".join(title for _, title in stack) or None
            sections.append(
                Section(
                    number=len(sections) + 1,
                    text=text,
                    heading_path=path_text,
                    image_count=images,
                )
            )
        lines, images = [], 0

    def walk(children: Iterable[Any]) -> None:
        nonlocal images
        for child in children:
            tag = child.tag.split("}")[-1]
            if tag == "p":
                paragraph = Paragraph(child, document)
                level = _heading_level(paragraph)
                if level is not None:
                    flush()
                    while stack and stack[-1][0] >= level:
                        stack.pop()
                    stack.append((level, paragraph.text.strip()))
                    lines.append(paragraph.text.strip())
                    images += _drawings(paragraph)
                    continue
                if _style_name(paragraph) == "Caption":
                    if paragraph.text.strip():
                        lines.append(paragraph.text.strip())
                    images += _drawings(paragraph)
                    continue
                if paragraph.text.strip():
                    lines.append(paragraph.text.strip())
                images += _drawings(paragraph)
            elif tag == "tbl":
                table_lines, table_images = _table_lines(Table(child, document))
                lines.extend(table_lines)
                images += table_images
            elif tag == "sdt":
                content = child.find(f"{_WORD}sdtContent")
                if content is not None:
                    walk(content.iterchildren())

    walk(document.element.body.iterchildren())
    flush()
    return clean_sections(sections, path)
