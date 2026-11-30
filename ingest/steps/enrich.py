"""Add the document title and the nearest heading to each chunk before embedding.

This is the cheap version of contextual retrieval: the citation keeps the raw chunk, but the
embedder sees where the chunk sits. The flag makes a with/without comparison possible.
"""

from __future__ import annotations

from pathlib import Path

from config import ENRICH_CHUNKS
from models.chunk import Chunk, Context


def enrich_text(title: str, chunk: Chunk) -> str:
    """The string the embedder sees: where the chunk sits, then the chunk."""
    head = f"{title} > {chunk.section}" if chunk.section else title
    return head + "\n" + chunk.text  # not an f-string: keeps the newline explicit


class EnrichStep:
    name = "enrich"

    def run(self, ctx: Context) -> Context:
        if not ENRICH_CHUNKS:
            ctx.embed_texts = []
            return ctx
        title = ctx.title or Path(ctx.path).stem
        ctx.embed_texts = [enrich_text(title, chunk) for chunk in ctx.chunks]
        return ctx
