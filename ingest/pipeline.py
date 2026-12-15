"""Pipes and filters: the runner chains steps in order. It knows nothing about what a step does."""

from __future__ import annotations

import logging
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from ai.embedder import Embedder, EmbeddingError, configured_embedding_model, paid_api_key
from config import PIPELINE_VERSION, processing_lock_timeout_seconds
from models.chunk import Context
from repositories.documents import DocumentWriter, RepositoryError, SupabaseDocumentWriter
from steps.base import Step
from steps.chunk import ChunkStep
from steps.dedupe import DedupeStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.parse import ParserError, ParseStep
from steps.store import NO_CHUNK_ERROR, STORE_FAILED_ERROR, StoreStep, is_unchanged, sha256_file

log = logging.getLogger("ingest")


def default_steps(
    writer: DocumentWriter | None = None,
    embed_step: Step | None = None,
) -> list[Step]:
    return [
        ParseStep(),
        ChunkStep(),
        DedupeStep(),
        EnrichStep(),
        embed_step if embed_step is not None else EmbedStep(),
        StoreStep(writer),
    ]


def run(
    ctx: Context,
    steps: Sequence[Step] | None = None,
    writer: DocumentWriter | None = None,
    embedding_model: str | None = None,
    *,
    force_reindex: bool = False,
) -> Context:
    lock_timeout = processing_lock_timeout_seconds()
    active_writer = writer or SupabaseDocumentWriter()
    active_steps = default_steps(active_writer) if steps is None else steps
    target_model = embedding_model if embedding_model is not None else configured_embedding_model()
    if ctx.content_hash is None:
        ctx.content_hash = sha256_file(ctx.path)
    # A changed title alters the enriched embedding input even with identical file bytes.
    if ctx.content_hash is not None and not force_reindex:
        state = active_writer.get_document_state(ctx.document_id)
        if is_unchanged(
            state,
            ctx.content_hash,
            target_model,
            PIPELINE_VERSION,
        ):
            log.info("skipped unchanged document=%s", ctx.document_id)
            ctx.skipped = "unchanged"
            return ctx
    lock_attempt = active_writer.mark_processing(ctx.document_id, stale_after_seconds=lock_timeout)
    if not lock_attempt.acquired:
        log.info("skipped already processing document=%s", ctx.document_id)
        ctx.skipped = "processing"
        return ctx
    if lock_attempt.reclaimed:
        age_label = (
            str(lock_attempt.previous_lock_age_seconds)
            if lock_attempt.previous_lock_age_seconds is not None
            else "unknown"
        )
        log.warning(
            "reclaimed stale processing lock document=%s age_seconds=%s",
            ctx.document_id,
            age_label,
        )
    released = False
    failure_error: str | None = None
    try:
        for step in active_steps:
            started = time.perf_counter()
            ctx = step.run(ctx)
            log.info(
                "step=%s document=%s ms=%.0f",
                step.name,
                ctx.document_id,
                (time.perf_counter() - started) * 1000,
            )
        released = True
    except (ParserError, EmbeddingError) as exc:
        failure_error = str(exc)
        raise
    except RepositoryError:
        failure_error = STORE_FAILED_ERROR
        raise
    except BaseException:
        failure_error = "the file could not be read"
        raise
    finally:
        if not released:
            try:
                active_writer.mark_failed(
                    ctx.document_id,
                    failure_error or "the file could not be read",
                )
            except Exception:  # noqa: BLE001 - never mask the original exception
                log.exception("could not mark failed document=%s", ctx.document_id)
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
    embedder: Embedder | None = None,
) -> BatchResult:
    """Run every job; one bad file becomes failed and the next one still runs."""
    # Validate lock timeout upfront so a misconfigured worker fails loudly before touching any job.
    processing_lock_timeout_seconds()
    # Stop before any file is read when the worker would embed without the paid key (#141).
    if embedder is None:
        paid_api_key()
    active_writer = writer or SupabaseDocumentWriter()
    # Share one EmbedStep across the indexing batch so pacing and daily quota span every file.
    shared_embed: Step = EmbedStep(embedder) if embedder is not None else EmbedStep()
    items: list[BatchItem] = []
    for document_id, path in jobs:
        try:
            finished = run(
                Context(document_id=document_id, path=path),
                steps=default_steps(active_writer, embed_step=shared_embed),
                writer=active_writer,
                embedding_model=embedder.model if embedder is not None else None,
            )
        except ParserError as exc:
            log.warning(
                "file failed document=%s type=%s",
                document_id,
                type(exc).__name__,
                exc_info=exc,
            )
            items.append(BatchItem(document_id, "failed", str(exc)))
        except EmbeddingError as exc:
            log.warning("pipeline failed document=%s type=%s", document_id, type(exc).__name__)
            items.append(BatchItem(document_id, "failed", str(exc)))
        except RepositoryError as exc:
            log.warning("pipeline failed document=%s type=%s", document_id, type(exc).__name__)
            items.append(BatchItem(document_id, "failed", STORE_FAILED_ERROR))
        except Exception:  # noqa: BLE001 - one bad file must never stop the batch
            log.exception("unexpected failure document=%s", document_id)
            items.append(BatchItem(document_id, "failed", "the file could not be read"))
        else:
            if finished.skipped == "unchanged":
                items.append(BatchItem(document_id, "ready"))
            elif finished.skipped == "processing":
                items.append(BatchItem(document_id, "skipped"))
            elif finished.chunks:
                items.append(BatchItem(document_id, "ready"))
            else:
                # StoreStep already wrote NO_CHUNK_ERROR; count it, never write twice.
                items.append(BatchItem(document_id, "failed", NO_CHUNK_ERROR))
    done = sum(1 for item in items if item.status == "ready")
    failed = sum(1 for item in items if item.status == "failed")
    if batch_id is not None:
        try:
            active_writer.record_batch_progress(batch_id, done, failed)
        except Exception:  # noqa: BLE001 - the counts are still returned to the caller
            log.exception("could not record batch progress batch=%s", batch_id)
    return BatchResult(done=done, failed=failed, items=items)
