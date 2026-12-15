"""Resume a Drive import from Postgres alone. No original files in Storage."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from repositories.documents import RepositoryError, SupabaseDocumentWriter


class ReconcileError(RepositoryError):
    """A production operator must reconcile access before the next run."""


class DriveIndex(SupabaseDocumentWriter):
    def __init__(self, owner: str):
        super().__init__()
        self.owner = str(UUID(owner))

    def inventory(self, levels: dict[str, str]) -> dict[str, dict[str, Any]]:
        admin = self._request(
            "GET",
            f"/rest/v1/profiles?user_id=eq.{self.owner}"
            "&role=eq.admin&status=eq.active&select=user_id",
            {},
        )
        if not admin:
            raise RepositoryError("active admin required")
        rows: dict[str, dict[str, Any]] = {}
        while True:
            page = self._request(
                "GET",
                "/rest/v1/documents?storage_path=like.drive:*"
                "&select=id,name,access_level,storage_path,status,chunks(count)"
                f"&order=id&limit=250&offset={len(rows)}",
                {},
            )
            if not page:
                return rows
            for row in page:
                key = row["id"]
                if key in rows or levels.get(key) != row["access_level"]:
                    raise ReconcileError(
                        "reconcile missing sources or changed access before import"
                    )
                rows[key] = row

    def create(self, key: str, name: str, kind: str, level: str) -> None:
        self._request(
            "POST",
            "/rest/v1/documents",
            {
                "id": key,
                "name": name,
                "file_type": kind,
                "access_level": level,
                "storage_path": f"drive:{key}:pending",
                "owner": self.owner,
                "status": "uploading",
            },
            prefer="return=minimal",
        )

    def mark_failed(self, document_id: str, error: str) -> None:
        # Provider exceptions can echo request data. Keep details out of document metadata.
        super().mark_failed(document_id, "Drive indexing failed. Check the approved run summary.")

    def verify(self, key: str, name: str, kind: str, level: str, marker: str) -> int:
        # Only checkpoint after the worker has committed the chunks.
        result = self._request(
            "PATCH",
            f"/rest/v1/documents?id=eq.{key}&status=eq.ready&access_level=eq.{level}&select=id",
            {"storage_path": marker, "name": name, "file_type": kind},
            prefer="return=representation",
        )
        if not result:
            raise RepositoryError("document is not ready")
        rows = self._request(
            "GET",
            f"/rest/v1/documents?id=eq.{key}&status=eq.ready"
            f"&access_level=eq.{level}&select=storage_path,chunks(count)",
            {},
        )
        if not rows or rows[0]["storage_path"] != marker or not rows[0]["chunks"][0]["count"]:
            raise RepositoryError("could not verify chunks")
        return int(rows[0]["chunks"][0]["count"])
