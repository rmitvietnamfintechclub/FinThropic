"""The only place the worker writes to Supabase: document status, warnings and chunks."""

from __future__ import annotations

import os
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from config import PROCESSING_LOCK_TIMEOUT_SECONDS
from models.chunk import Chunk

Transport = Callable[[str, str, dict[str, Any], dict[str, str]], tuple[int, Any]]


@dataclass(frozen=True)
class LockAttempt:
    """Outcome of trying to acquire a document's processing lock (#300)."""

    acquired: bool
    reclaimed: bool = False
    previous_lock_age_seconds: int | None = None


@dataclass(frozen=True)
class DocumentState:
    """Stored indexing state used to skip unchanged runs and enforce the processing lock."""

    status: str
    content_hash: str | None = None
    embedding_model: str | None = None
    pipeline_version: str | None = None
    processing_started_at: datetime | None = None


class RepositoryError(Exception):
    """The worker could not write to Supabase."""


class DocumentWriter(Protocol):
    def get_document_state(self, document_id: str) -> DocumentState | None: ...

    def mark_processing(
        self,
        document_id: str,
        stale_after_seconds: int = PROCESSING_LOCK_TIMEOUT_SECONDS,
    ) -> LockAttempt: ...

    def mark_failed(self, document_id: str, error: str) -> None: ...

    def save_result(
        self,
        document_id: str,
        chunks: list[Chunk],
        warnings: list[str],
        status: str = "ready",
        error: str | None = None,
        content_hash: str | None = None,
    ) -> None: ...

    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None: ...


class SupabaseDocumentWriter:
    """One httpx POST to the PostgREST RPC endpoint; the function does the transaction."""

    def __init__(self, transport: Transport | None = None) -> None:
        self._transport: Transport = transport or _httpx_transport

    def get_document_state(self, document_id: str) -> DocumentState | None:
        response = self._request(
            "GET",
            f"/rest/v1/documents?id=eq.{document_id}"
            "&select=status,content_hash,chunks(embedding_model,pipeline_version)&chunks.limit=1",
            {},
        )
        if not isinstance(response, list) or not response:
            return None
        row = response[0]
        if not isinstance(row, dict):
            return None
        chunks = row.get("chunks")
        first_chunk: dict[str, Any] = (
            chunks[0] if isinstance(chunks, list) and chunks and isinstance(chunks[0], dict) else {}
        )
        return DocumentState(
            status=str(row.get("status", "")),
            content_hash=row.get("content_hash"),
            embedding_model=first_chunk.get("embedding_model"),
            pipeline_version=first_chunk.get("pipeline_version"),
        )

    def mark_processing(
        self,
        document_id: str,
        stale_after_seconds: int = PROCESSING_LOCK_TIMEOUT_SECONDS,
    ) -> LockAttempt:
        if stale_after_seconds <= 0:
            raise ValueError(f"stale_after_seconds must be positive, got {stale_after_seconds}")
        response = self._request(
            "POST",
            "/rest/v1/rpc/acquire_processing_lock",
            {
                "p_document_id": document_id,
                "p_stale_after_seconds": stale_after_seconds,
            },
        )
        row: dict[str, Any] | None = None
        if isinstance(response, list) and response and isinstance(response[0], dict):
            row = response[0]
        elif isinstance(response, dict):
            row = response
        if row is None:
            return LockAttempt(acquired=False)
        raw_age = row.get("previous_lock_age_seconds")
        previous_age = (
            raw_age if isinstance(raw_age, int) and not isinstance(raw_age, bool) else None
        )
        return LockAttempt(
            acquired=bool(row.get("acquired", False)),
            reclaimed=bool(row.get("reclaimed", False)),
            previous_lock_age_seconds=previous_age,
        )

    def mark_failed(self, document_id: str, error: str) -> None:
        self._patch_document(
            document_id,
            {"status": "failed", "error": error, "processing_started_at": None},
        )

    def save_result(
        self,
        document_id: str,
        chunks: list[Chunk],
        warnings: list[str],
        status: str = "ready",
        error: str | None = None,
        content_hash: str | None = None,
    ) -> None:
        payload_chunks: list[dict[str, Any]] = []
        for chunk in chunks:
            embedding = chunk.embedding
            if embedding is None:
                raise RepositoryError(f"chunk {chunk.chunk_index} has no embedding")
            payload_chunks.append(
                {
                    "chunk_index": chunk.chunk_index,
                    "page": chunk.page,
                    "section": chunk.section,
                    "sheet": chunk.sheet,
                    "row": chunk.row,
                    "text": chunk.text,
                    "text_hash": chunk.text_hash,
                    "embedding": embedding,
                    "embedding_model": chunk.embedding_model,
                    "pipeline_version": chunk.pipeline_version,
                }
            )
        body: dict[str, Any] = {
            "p_document_id": document_id,
            "p_status": status,
            "p_error": error,
            "p_warnings": warnings,
            "p_chunks": payload_chunks,
            "p_content_hash": content_hash,
        }
        self._request("POST", "/rest/v1/rpc/replace_document_chunks", body)

    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None:
        self._request(
            "PATCH",
            f"/rest/v1/upload_batches?id=eq.{batch_id}",
            {"done_count": done, "failed_count": failed},
            prefer="return=minimal",
        )

    def _patch_document(self, document_id: str, fields: dict[str, Any]) -> None:
        self._request(
            "PATCH",
            f"/rest/v1/documents?id=eq.{document_id}",
            fields,
            prefer="return=minimal",
        )

    def _request(
        self,
        method: str,
        path: str,
        body: dict[str, Any],
        prefer: str | None = None,
    ) -> Any:
        url, key = self._credentials()
        headers = {**self._auth_headers(key), "Content-Type": "application/json"}
        if prefer is not None:
            headers["Prefer"] = prefer
        status, response = self._transport(method, f"{url}{path}", body, headers)
        if not 200 <= status < 300:
            raise RepositoryError(
                f"SUPABASE_URL {url}: {method} {path} failed with status {status}: {response}"
            )
        return response

    @staticmethod
    def _auth_headers(key: str) -> dict[str, str]:
        # Modern Supabase secret keys are opaque. Only legacy service-role JWTs use Bearer.
        if key.startswith("sb_secret_"):
            return {"apikey": key}
        return {"apikey": key, "Authorization": f"Bearer {key}"}

    def _credentials(self) -> tuple[str, str]:
        url = os.environ.get("SUPABASE_URL")
        if not url:
            raise RepositoryError("missing environment variable: SUPABASE_URL")
        key = os.environ.get("SUPABASE_SECRET_KEY")
        if not key:
            raise RepositoryError("missing environment variable: SUPABASE_SECRET_KEY")
        return url.rstrip("/"), key


def _httpx_transport(
    method: str, url: str, payload: dict[str, Any], headers: dict[str, str]
) -> tuple[int, Any]:
    import httpx

    try:
        if method == "GET":
            response = httpx.request(method, url, headers=headers, timeout=30)
        else:
            response = httpx.request(method, url, json=payload, headers=headers, timeout=30)
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise RepositoryError(f"cannot reach SUPABASE_URL: {exc}") from exc
    if not response.content:
        return response.status_code, {}
    try:
        body: Any = response.json()
    except ValueError:
        body = {"error": response.text[:200]}  # a proxy's HTML error page, for example
    return response.status_code, body


class NullDocumentWriter:
    """A writer that does nothing, for tests and local runs that must not touch Supabase."""

    def get_document_state(self, document_id: str) -> DocumentState | None:
        return None

    def mark_processing(
        self,
        document_id: str,
        stale_after_seconds: int = PROCESSING_LOCK_TIMEOUT_SECONDS,
    ) -> LockAttempt:
        return LockAttempt(acquired=True)

    def mark_failed(self, document_id: str, error: str) -> None:
        pass

    def save_result(
        self,
        document_id: str,
        chunks: list[Chunk],
        warnings: list[str],
        status: str = "ready",
        error: str | None = None,
        content_hash: str | None = None,
    ) -> None:
        pass

    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None:
        pass


class FakeDocumentWriter:
    """Records calls and document state for unit tests; no network, no database."""

    def __init__(self, clock: Callable[[], datetime] | None = None) -> None:
        self._clock: Callable[[], datetime] = clock or (lambda: datetime.now(UTC))
        self._lock = threading.Lock()
        self.calls: list[str] = []
        self.saved: list[tuple[str, list[Chunk], list[str], str, str | None]] = []
        self.failures: list[tuple[str, str]] = []
        self.batch_progress: list[tuple[str, int, int]] = []
        self.states: dict[str, DocumentState] = {}
        self.content_hashes: dict[str, str | None] = {}

    def get_document_state(self, document_id: str) -> DocumentState | None:
        with self._lock:
            return self.states.get(document_id)

    def mark_processing(
        self,
        document_id: str,
        stale_after_seconds: int = PROCESSING_LOCK_TIMEOUT_SECONDS,
    ) -> LockAttempt:
        if stale_after_seconds <= 0:
            raise ValueError(f"stale_after_seconds must be positive, got {stale_after_seconds}")
        with self._lock:
            now = self._clock()
            self.calls.append("mark_processing")
            previous = self.states.get(document_id)
            reclaimed = False
            previous_age: int | None = None
            if previous is not None and previous.status == "processing":
                if previous.processing_started_at is not None:
                    age_seconds = (now - previous.processing_started_at).total_seconds()
                    if age_seconds < stale_after_seconds:
                        return LockAttempt(acquired=False)
                    previous_age = max(0, int(age_seconds))
                reclaimed = True
            self.states[document_id] = DocumentState(
                status="processing",
                content_hash=previous.content_hash if previous else None,
                embedding_model=previous.embedding_model if previous else None,
                pipeline_version=previous.pipeline_version if previous else None,
                processing_started_at=now,
            )
            return LockAttempt(
                acquired=True,
                reclaimed=reclaimed,
                previous_lock_age_seconds=previous_age,
            )

    def mark_failed(self, document_id: str, error: str) -> None:
        with self._lock:
            self.calls.append("mark_failed")
            self.failures.append((document_id, error))
            previous = self.states.get(document_id)
            self.states[document_id] = DocumentState(
                status="failed",
                content_hash=previous.content_hash if previous else None,
                embedding_model=previous.embedding_model if previous else None,
                pipeline_version=previous.pipeline_version if previous else None,
                processing_started_at=None,
            )

    def save_result(
        self,
        document_id: str,
        chunks: list[Chunk],
        warnings: list[str],
        status: str = "ready",
        error: str | None = None,
        content_hash: str | None = None,
    ) -> None:
        with self._lock:
            self.calls.append("save_result")
            self.saved.append((document_id, chunks, warnings, status, error))
            previous = self.states.get(document_id)
            stored_hash = (
                content_hash
                if content_hash is not None
                else (previous.content_hash if previous else None)
            )
            self.content_hashes[document_id] = stored_hash
            first = chunks[0] if chunks else None
            self.states[document_id] = DocumentState(
                status=status,
                content_hash=stored_hash,
                embedding_model=first.embedding_model if first else None,
                pipeline_version=first.pipeline_version if first else None,
                processing_started_at=None,
            )

    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None:
        with self._lock:
            self.calls.append("record_batch_progress")
            self.batch_progress.append((batch_id, done, failed))
