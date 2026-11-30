"""Pipes and filters: the runner chains steps in order. It knows nothing about what a step does."""

from __future__ import annotations

import logging
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from ai.embedder import EmbeddingError
from models.chunk import Context
from repositories.documents import DocumentWriter, RepositoryError, SupabaseDocumentWriter
from steps.base import Step
from steps.chunk import ChunkStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.parse import ParserError, ParseStep
from steps.store import NO_CHUNK_ERROR, StoreStep

log = logging.getLogger("ingest")


def default_steps(writer: DocumentWriter | None = None) -> list[Step]:
    return [ParseStep(), ChunkStep(), EnrichStep(), EmbedStep(), StoreStep(writer)]


def run(
    ctx: Context,
    steps: Sequence[Step] | None = None,
    writer: DocumentWriter | None = None,
) -> Context:
    active_writer = writer or SupabaseDocumentWriter()
    active_writer.mark_processing(ctx.document_id)
    try:
        for step in default_steps(active_writer) if steps is None else steps:
            started = time.perf_counter()
            ctx = step.run(ctx)
            log.info(
                "step=%s document=%s ms=%.0f",
                step.name,
                ctx.document_id,
                (time.perf_counter() - started) * 1000,
            )
    except (ParserError, EmbeddingError) as exc:
        active_writer.mark_failed(ctx.document_id, str(exc))
        raise
    return ctx


@dataclass
class BatchItem:
    document_id: str
    status: str
    error: str | None = None


@dataclass
class BatchResult:
    done: int
    failed: int
    items: list[BatchItem]


def run_batch(
    jobs: Iterable[tuple[str, str]],
    writer: DocumentWriter | None = None,
    batch_id: str | None = None,
) -> BatchResult:
    """Run every job; one bad file becomes failed and the next one still runs."""
    active_writer = writer or SupabaseDocumentWriter()
    items: list[BatchItem] = []
    for document_id, path in jobs:
        try:
            finished = run(Context(document_id=document_id, path=path), writer=active_writer)
        except ParserError as exc:
            log.warning(
                "file failed document=%s type=%s",
                document_id,
                type(exc).__name__,
                exc_info=exc,
            )
            items.append(BatchItem(document_id, "failed", str(exc)))
        except (EmbeddingError, RepositoryError) as exc:
            log.warning("pipeline failed document=%s type=%s", document_id, type(exc).__name__)
            items.append(BatchItem(document_id, "failed", str(exc)))
        except Exception:  # noqa: BLE001 - one bad file must never stop the batch
            log.exception("unexpected failure document=%s", document_id)
            try:
                active_writer.mark_failed(document_id, "the file could not be read")
            except Exception:  # noqa: BLE001 - a failed status write must not stop the batch
                log.exception("could not mark failed document=%s", document_id)
            items.append(BatchItem(document_id, "failed", "the file could not be read"))
        else:
            if finished.chunks:
                items.append(BatchItem(document_id, "ready"))
            else:
                # StoreStep already wrote NO_CHUNK_ERROR; count it, never write twice.
                items.append(BatchItem(document_id, "failed", NO_CHUNK_ERROR))
    done = sum(1 for item in items if item.status == "ready")
    failed = len(items) - done
    if batch_id is not None:
        try:
            active_writer.record_batch_progress(batch_id, done, failed)
        except Exception:  # noqa: BLE001 - the counts are still returned to the caller
            log.exception("could not record batch progress batch=%s", batch_id)
    return BatchResult(done=done, failed=failed, items=items)
