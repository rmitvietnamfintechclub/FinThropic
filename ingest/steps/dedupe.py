"""Give every chunk a fingerprint of its text, so identical chunks in different files are found.

Two files can hold the same pages: a rule book as .docx and as PDF, or two decks of one series.
The file hash (PBI-008.3) does not see this, because the files differ byte for byte. The chunk
text hash does: the same normalised text gets the same `text_hash`, whatever file it came from.

Search keeps one copy per `text_hash` (ADR 0034), so the same passage never fills two of the top
slots and the citation list does not repeat itself. Every file keeps its own rows, so deleting or
reclassifying one file never touches the copy in another.

The hash is of the citation text (`chunk.text`), not of the enriched text the embedder reads:
enrichment adds the document title, which differs between the two files.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata

from models.chunk import Context

_WHITESPACE = re.compile(r"\s+")


def normalise_text(text: str) -> str:
    """Unicode NFC, every run of whitespace as one space, no space at either end.

    public.chunk_text_hash() in migration 20261208113000_chunk_text_hash.sql is the same rule
    in SQL: keep the two in step (a pgTAP test compares them).
    """
    return _WHITESPACE.sub(" ", unicodedata.normalize("NFC", text)).strip()


def text_hash(text: str) -> str:
    """The hex SHA-256 of the normalised text."""
    return hashlib.sha256(normalise_text(text).encode("utf-8")).hexdigest()


class DedupeStep:
    name = "dedupe"

    def run(self, ctx: Context) -> Context:
        for chunk in ctx.chunks:
            chunk.text_hash = text_hash(chunk.text)
        return ctx
