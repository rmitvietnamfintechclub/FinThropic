"""Turn each chunk into a normalised vector with task type 'document'."""

from __future__ import annotations

from ai.embedder import TASK_DOCUMENT, Embedder, build_embedder, configured_embedding_model
from config import PIPELINE_VERSION
from models.chunk import Context


class EmbedStep:
    name = "embed"

    def __init__(self, embedder: Embedder | None = None) -> None:
        self._embedder = embedder

    @property
    def target_model(self) -> str:
        """The 'provider:model' string this step will write, without requiring an API key."""
        if self._embedder is not None:
            return self._embedder.model
        return configured_embedding_model()

    def run(self, ctx: Context) -> Context:
        if not ctx.chunks:
            return ctx
        if self._embedder is None:
            self._embedder = build_embedder()
        embedder = self._embedder
        vectors = embedder.embed(
            ctx.embed_texts or [chunk.text for chunk in ctx.chunks], TASK_DOCUMENT
        )
        for chunk, vector in zip(ctx.chunks, vectors, strict=True):
            chunk.embedding = vector
            chunk.embedding_model = embedder.model
            chunk.pipeline_version = PIPELINE_VERSION
        return ctx
