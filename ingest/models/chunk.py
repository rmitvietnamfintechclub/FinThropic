"""Data shapes shared by the steps. No I/O here."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Page:
    number: int  # the real PDF page index, starting at 1 (never the number printed on the slide)
    text: str
    image_count: int = 0


@dataclass
class Section:
    """One heading and everything under it, for files that have no pages (DOCX)."""

    number: int  # 1-based reading order
    text: str
    heading_path: str | None = None
    image_count: int = 0


@dataclass
class Chunk:
    document_id: str
    page: int | None  # PDF only
    chunk_index: int
    text: str
    section: str | None = None  # DOCX: the heading path, for the citation
    embedding: list[float] | None = None
    embedding_model: str | None = None
    pipeline_version: str | None = None


@dataclass
class Context:
    """What flows through the pipeline. Each step reads it and returns it with fields added."""

    document_id: str
    path: str
    pages: list[Page | Section] = field(default_factory=list)
    chunks: list[Chunk] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
