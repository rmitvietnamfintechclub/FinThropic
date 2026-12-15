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
    """One heading with what is under it, or one spreadsheet block: a unit without pages."""

    number: int  # 1-based reading order
    text: str
    heading_path: str | None = None
    sheet: str | None = None
    row: int | None = None
    # Spreadsheet block: the label and header lines that `text` starts with. The chunker repeats
    # them at the top of every chunk when the block has to be split.
    header: str | None = None
    image_count: int = 0


@dataclass
class Chunk:
    document_id: str
    page: int | None  # PDF only
    chunk_index: int
    text: str
    section: str | None = None  # DOCX: the heading path, for the citation
    sheet: str | None = None  # XLSX: the sheet name
    row: int | None = None  # XLSX/CSV: the first data row of the block
    embedding: list[float] | None = None
    embedding_model: str | None = None
    pipeline_version: str | None = None
    # SHA-256 of the normalised text (steps/dedupe.py): the same text in two files, the same hash.
    text_hash: str | None = None


@dataclass
class Context:
    """What flows through the pipeline. Each step reads it and returns it with fields added."""

    document_id: str
    path: str
    pages: list[Page | Section] = field(default_factory=list)
    chunks: list[Chunk] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    # the two new fields go at the END on purpose: every caller uses keywords today,
    # and this keeps a hypothetical positional caller from binding pages to title
    title: str | None = None  # documents.name when the worker knows it
    embed_texts: list[str] = field(default_factory=list)  # what the embedder reads
    content_hash: str | None = None  # SHA-256 hex digest of the raw file bytes
    skipped: str | None = None  # "unchanged" or "processing" when the run exited early
