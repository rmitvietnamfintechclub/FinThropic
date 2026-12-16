"""Measure a folder of documents against the Supabase Free plan limits (PBI-014.1, #103).

Prints file names and sizes only, never document text. Each file is parsed and chunked locally by
the ingest worker's own steps; nothing is embedded or sent anywhere. Use the synthetic files in
fixtures/public: the club's current files are EBMB level (docs/DOCUMENTS.md, #244).

Run from the repository root, with the packages of ingest/requirements.txt installed:

    python scripts/measure-limits.py fixtures/public

The database figure estimates what the documents add (their rows in documents and chunks, with
indexes). It does not include the schema, Auth and Storage tables that every project already has.
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "ingest"))

try:
    from config import EMBEDDING_DIMENSIONS
    from steps.chunk import chunk
    from steps.parse import ParserError, parse_any
except ImportError as exc:
    sys.exit(f"Cannot load the ingest parser ({exc}). Install ingest/requirements.txt first.")

MB = 1024 * 1024
FILE_LIMIT_BYTES = 1024 * MB  # Supabase Free plan: 1 GB of file storage
DATABASE_LIMIT_BYTES = 500 * MB  # Supabase Free plan: 500 MB database
SUPPORTED_SUFFIXES = (".pdf", ".docx", ".xlsx", ".csv")  # documents.file_type allows these four

# One stored vector: 4 bytes per dimension plus an 8-byte header (pgvector), 3,080 bytes at 768.
VECTOR_BYTES = 4 * EMBEDDING_DIMENSIONS + 8
# Measured on 3 Dec 2026 with Postgres 17 and the tables of supabase/migrations: 2,000 chunks of
# about 1,290 bytes of text (random words from a small English and Vietnamese vocabulary) with
# random vectors, then VACUUM and pg_relation_size, the TOAST size and pg_indexes_size. Measured
# total: 13,976 bytes per chunk; these factors give 13,914. A small vocabulary repeats few words,
# so real text should need less for the search columns and GIN indexes: this errs high.
# Re-measure if the chunks table, its indexes or the chunk size changes.
# The two stored tsvector columns (fts, fts_unaccent) together, per byte of chunk text.
SEARCH_COLUMNS_PER_TEXT_BYTE = 2.5
# The two GIN indexes on those columns, per byte of chunk text.
GIN_INDEXES_PER_TEXT_BYTE = 3.5
# The primary key and the (document_id, chunk_index) unique index, per chunk.
BTREE_INDEXES_PER_CHUNK = 110
# Row headers, ids, numbers, model and pipeline names, TOAST chunking and page fill, per chunk.
CHUNK_ROW_BYTES = 1700
# One documents row with its indexes (100 rows measured: 1,229 bytes each).
DOCUMENT_ROW_BYTES = 1250


@dataclass
class FileResult:
    name: str
    file_type: str
    size_bytes: int
    chunk_count: int
    text_bytes: int
    status: str


def measure_file(path: Path) -> FileResult:
    """Read and chunk one file the way the worker does; a file it would reject has no chunks."""
    size = path.stat().st_size
    file_type = path.suffix.lower().lstrip(".")
    try:
        chunks = chunk(path.stem, parse_any(str(path)))
    except ParserError as exc:
        return FileResult(path.name, file_type, size, 0, 0, f"failed: {exc}")
    except Exception:  # noqa: BLE001 - the worker also marks any other failure as failed (pipeline.py)
        return FileResult(path.name, file_type, size, 0, 0, "failed: the file could not be read")
    if not chunks:
        return FileResult(path.name, file_type, size, 0, 0, "failed: no chunk")
    text_bytes = sum(len(item.text.encode("utf-8")) for item in chunks)
    return FileResult(path.name, file_type, size, len(chunks), text_bytes, "ready")


def chunk_bytes(chunk_count: int, text_bytes: int) -> dict[str, float]:
    """Estimated database bytes for the chunks, by part."""
    return {
        "vectors": chunk_count * VECTOR_BYTES,
        "text": text_bytes,
        "search columns": text_bytes * SEARCH_COLUMNS_PER_TEXT_BYTE,
        "indexes": text_bytes * GIN_INDEXES_PER_TEXT_BYTE + chunk_count * BTREE_INDEXES_PER_CHUNK,
        "rows": chunk_count * CHUNK_ROW_BYTES,
    }


def percent(part: float, whole: float) -> str:
    return f"{100 * part / whole:.2f}%"


def megabytes(value: float) -> str:
    return f"{value / MB:,.2f} MB"


def report(folder: Path) -> int:
    files = sorted(
        path
        for path in folder.rglob("*")
        if path.is_file() and path.suffix.lower() in SUPPORTED_SUFFIXES
    )
    if not files:
        print(f"No {', '.join(SUPPORTED_SUFFIXES)} file in {folder}", file=sys.stderr)
        return 2

    results = [measure_file(path) for path in files]
    width = max(len(result.name) for result in results)
    print(f"{'file':<{width}}  type  {'size':>10}  chunks  status")
    for result in results:
        print(
            f"{result.name:<{width}}  {result.file_type:<4}  "
            f"{result.size_bytes / 1024:>7,.1f} KB  {result.chunk_count:>6}  {result.status}"
        )

    file_total = sum(result.size_bytes for result in results)
    chunk_total = sum(result.chunk_count for result in results)
    text_total = sum(result.text_bytes for result in results)
    parts = chunk_bytes(chunk_total, text_total)
    parts["document rows"] = len(results) * DOCUMENT_ROW_BYTES
    database_total = sum(parts.values())

    print()
    print(
        f"Files:     {len(results)} files, {megabytes(file_total)} of "
        f"{megabytes(FILE_LIMIT_BYTES)} file storage = {percent(file_total, FILE_LIMIT_BYTES)}"
    )
    print(
        f"Database:  {chunk_total} chunks, about {megabytes(database_total)} of "
        f"{megabytes(DATABASE_LIMIT_BYTES)} = {percent(database_total, DATABASE_LIMIT_BYTES)}"
    )
    print("           " + ", ".join(f"{name} {megabytes(size)}" for name, size in parts.items()))
    if chunk_total:
        per_chunk = sum(chunk_bytes(chunk_total, text_total).values()) / chunk_total
        print(
            f"Per chunk: about {per_chunk / 1024:,.1f} KB, so the database limit holds about "
            f"{int(DATABASE_LIMIT_BYTES // per_chunk):,} chunks of this kind"
        )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Measure a folder of documents against the Supabase Free plan limits."
    )
    parser.add_argument("folder", type=Path, help="folder of documents, e.g. fixtures/public")
    args = parser.parse_args()
    if not args.folder.is_dir():
        print(f"Not a folder: {args.folder}", file=sys.stderr)
        return 2
    return report(args.folder)


if __name__ == "__main__":
    sys.exit(main())
import os
