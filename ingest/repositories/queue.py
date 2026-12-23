"""The files the Admin uploaded that wait to be indexed (ADR 0042)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from repositories.documents import RepositoryError, SupabaseDocumentWriter

BUCKET = "documents"
PAGE = 100


@dataclass(frozen=True)
class QueuedFile:
    document_id: str
    name: str
    storage_path: str
    access_level: str
    batch_id: str | None


class UploadQueue(SupabaseDocumentWriter):
    """A document waits when it is `processing` and nobody holds its lock, or the lock is dead."""

    def waiting(self, stale_after_seconds: int) -> list[QueuedFile]:
        dead = datetime.now(UTC) - timedelta(seconds=stale_after_seconds)
        rows = self._request(
            "GET",
            "/rest/v1/documents?status=eq.processing"
            f"&or=(processing_started_at.is.null,processing_started_at.lt.{dead:%Y-%m-%dT%H:%M:%SZ})"
            "&storage_path=not.like.drive:*"
            f"&select=id,name,storage_path,access_level,batch_id&order=created_at,id&limit={PAGE}",
            {},
        )
        return [
            QueuedFile(r["id"], r["name"], r["storage_path"], r["access_level"], r["batch_id"])
            for r in rows
        ]

    def download(self, storage_path: str, target: Path) -> None:
        import httpx

        url, key = self._credentials()
        try:
            with httpx.stream(
                "GET",
                f"{url}/storage/v1/object/{BUCKET}/{quote(storage_path)}",
                headers=self._auth_headers(key),
                timeout=60,
            ) as response:
                if response.status_code != 200:
                    raise RepositoryError(f"storage answered {response.status_code}")
                with target.open("wb") as out:
                    for part in response.iter_bytes():
                        out.write(part)
        except httpx.HTTPError as exc:
            raise RepositoryError(f"cannot reach storage: {type(exc).__name__}") from exc

    def same_content(self, file: QueuedFile, content_hash: str) -> str | None:
        """The name of a ready document with the same bytes at the same level, or None."""
        rows = self._request(
            "GET",
            f"/rest/v1/documents?content_hash=eq.{content_hash}&status=eq.ready"
            f"&access_level=eq.{file.access_level}&id=neq.{file.document_id}&select=name&limit=1",
            {},
        )
        return str(rows[0]["name"]) if rows else None

    def refresh_batch(self, batch_id: str) -> None:
        """Counts from the rows, so a retry never overwrites the batch with its own small total."""
        rows = self._request("GET", f"/rest/v1/documents?batch_id=eq.{batch_id}&select=status", {})
        found = [row["status"] for row in rows]
        self.record_batch_progress(batch_id, found.count("ready"), found.count("failed"))
