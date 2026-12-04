"""The only place the worker writes to Supabase: document status, warnings and chunks."""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from models.chunk import Chunk

Transport = Callable[[str, str, dict[str, Any], dict[str, str]], tuple[int, Any]]


@dataclass(frozen=True)
class DocumentState:
    """Stored indexing state used to skip unchanged runs and enforce the processing lock."""

    status: str
    content_hash: str | None = None
    embedding_model: str | None = None
    pipeline_version: str | None = None


class RepositoryError(Exception):
    """The worker could not write to Supabase."""


class DocumentWriter(Protocol):
    def get_document_state(self, document_id: str) -> DocumentState | None: ...

    def mark_processing(self, document_id: str) -> bool: ...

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

    def mark_processing(self, document_id: str) -> bool:
        response = self._request(
            "PATCH",
            f"/rest/v1/documents?id=eq.{document_id}&status=neq.processing",
            {"status": "processing"},
            prefer="return=representation",
        )
        return isinstance(response, list) and len(response) > 0

    def mark_failed(self, document_id: str, error: str) -> None:
        self._patch_document(document_id, {"status": "failed", "error": error})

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
        headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }
        if prefer is not None:
            headers["Prefer"] = prefer
        status, response = self._transport(method, f"{url}{path}", body, headers)
        if not 200 <= status < 300:
            raise RepositoryError(
                f"SUPABASE_URL {url}: {method} {path} failed with status {status}: {response}"
            )
        return response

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

    def mark_processing(self, document_id: str) -> bool:
        return True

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

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.saved: list[tuple[str, list[Chunk], list[str], str, str | None]] = []
        self.failures: list[tuple[str, str]] = []
        self.batch_progress: list[tuple[str, int, int]] = []
        self.states: dict[str, DocumentState] = {}
        self.content_hashes: dict[str, str | None] = {}

    def get_document_state(self, document_id: str) -> DocumentState | None:
        return self.states.get(document_id)

    def mark_processing(self, document_id: str) -> bool:
        self.calls.append("mark_processing")
        previous = self.states.get(document_id)
        if previous is not None and previous.status == "processing":
            return False
        self.states[document_id] = DocumentState(
            status="processing",
            content_hash=previous.content_hash if previous else None,
            embedding_model=previous.embedding_model if previous else None,
            pipeline_version=previous.pipeline_version if previous else None,
        )
        return True

    def mark_failed(self, document_id: str, error: str) -> None:
        self.calls.append("mark_failed")
        self.failures.append((document_id, error))
        previous = self.states.get(document_id)
        self.states[document_id] = DocumentState(
            status="failed",
            content_hash=previous.content_hash if previous else None,
            embedding_model=previous.embedding_model if previous else None,
            pipeline_version=previous.pipeline_version if previous else None,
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
        )

    def record_batch_progress(self, batch_id: str, done: int, failed: int) -> None:
        self.calls.append("record_batch_progress")
        self.batch_progress.append((batch_id, done, failed))
