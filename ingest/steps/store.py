"""Write chunks, their embeddings and the document status to Supabase."""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from pathlib import Path

from config import LOW_TEXT_WORDS
from models.chunk import Context, Page, Section
from repositories.documents import DocumentState, DocumentWriter, SupabaseDocumentWriter

# The error saved when a file yields no chunk; the batch runner reports the same text.
NO_CHUNK_ERROR = "no chunk produced"
# The error saved when storing chunks fails; avoids reporting a DB outage as a bad file.
STORE_FAILED_ERROR = "the index could not be saved, retry"
_HASH_READ_BYTES = 65_536


def sha256_file(path: str) -> str | None:
    """Return the hex SHA-256 of the file bytes, or None when no file exists at path."""
    file_path = Path(path)
    if not file_path.is_file():
        return None
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        for block in iter(lambda: handle.read(_HASH_READ_BYTES), b""):
            digest.update(block)
    return digest.hexdigest()


def is_unchanged(
    state: DocumentState | None,
    content_hash: str | None,
    embedding_model: str,
    pipeline_version: str,
) -> bool:
    """True when a ready document already holds chunks for this exact file, model and version."""
    if state is None or content_hash is None:
        return False
    return (
        state.status == "ready"
        and state.content_hash == content_hash
        and state.embedding_model == embedding_model
        and state.pipeline_version == pipeline_version
    )


def page_warnings(pages: Sequence[Page | Section]) -> list[str]:
    """A page or section with a picture and fewer than LOW_TEXT_WORDS words gets a warning."""
    return [
        f"page {page.number}: picture, little text"
        for page in pages
        if page.image_count > 0 and len(page.text.split()) < LOW_TEXT_WORDS
    ]


class StoreStep:
    name = "store"

    def __init__(self, writer: DocumentWriter | None = None) -> None:
        self._writer = writer

    def run(self, ctx: Context) -> Context:
        ctx.warnings = page_warnings(ctx.pages)
        writer = self._writer or SupabaseDocumentWriter()
        if not ctx.chunks:
            writer.mark_failed(ctx.document_id, NO_CHUNK_ERROR)
            return ctx
        if ctx.content_hash is None:
            ctx.content_hash = sha256_file(ctx.path)
        writer.save_result(
            ctx.document_id,
            ctx.chunks,
            ctx.warnings,
            content_hash=ctx.content_hash,
        )
        return ctx
