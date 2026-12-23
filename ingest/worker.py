"""Index every uploaded file that waits: python -m worker from ingest/ (ADR 0042)."""

from __future__ import annotations

import logging
import os
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Protocol

from ai.embedder import Embedder
from config import processing_lock_timeout_seconds
from pipeline import run_batch
from repositories.documents import DocumentWriter, RepositoryError
from repositories.queue import QueuedFile, UploadQueue
from steps.store import sha256_file

log = logging.getLogger("ingest")

MISSING_FILE = "the file could not be read from storage"


class Queue(DocumentWriter, Protocol):
    def waiting(self, stale_after_seconds: int) -> list[QueuedFile]: ...

    def download(self, storage_path: str, target: Path) -> None: ...

    def same_content(self, file: QueuedFile, content_hash: str) -> str | None: ...

    def refresh_batch(self, batch_id: str) -> None: ...


def local_name(name: str) -> str:
    """The document's real name, safe as a file name: its stem is the title the embedder reads."""
    path = Path(name.replace("/", "_"))
    stem = path.stem.encode()[:200].decode(errors="ignore")  # file systems allow 255 bytes
    return (stem or "file") + path.suffix.lower()


def drain(queue: Queue, embedder: Embedder | None = None) -> tuple[int, int]:
    """Index until nothing waits, also what arrives meanwhile. Returns (ready, failed)."""
    timeout = processing_lock_timeout_seconds()
    tried: set[str] = set()
    batches: set[str] = set()
    copies = 0

    def jobs(tmp: Path) -> Iterator[tuple[str, str]]:
        # One file at a time: the file before is stored by now, so its copy is recognised.
        nonlocal copies
        while files := [f for f in queue.waiting(timeout) if f.document_id not in tried]:
            for file in files:
                tried.add(file.document_id)
                if file.batch_id:
                    batches.add(file.batch_id)
                folder = tmp / file.document_id
                folder.mkdir()
                path = folder / local_name(file.name)
                try:
                    queue.download(file.storage_path, path)
                    first = queue.same_content(file, sha256_file(str(path)) or "")
                except RepositoryError:
                    log.warning("could not read document=%s", file.document_id)
                    first, problem = None, MISSING_FILE
                else:
                    problem = f"The same as “{first}”. The first copy is kept." if first else ""
                if problem:
                    copies += 1
                    queue.mark_failed(file.document_id, problem)
                else:
                    yield file.document_id, str(path)
                path.unlink(missing_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        result = run_batch(jobs(Path(tmp)), writer=queue, embedder=embedder)
    for batch_id in sorted(batches):
        queue.refresh_batch(batch_id)
    return result.done, result.failed + copies


def main() -> None:
    ready, failed = drain(UploadQueue())
    # Counts only: Actions logs of this repository are public.
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary and ready + failed:
        with open(summary, "a", encoding="utf-8") as out:
            out.write(f"Ready: {ready}, failed: {failed}\n")


if __name__ == "__main__":
    main()
