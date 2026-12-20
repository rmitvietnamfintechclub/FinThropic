"""Resume a Drive import from Postgres alone. No original files in Storage."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from repositories.documents import RepositoryError, SupabaseDocumentWriter


class ReconcileError(RepositoryError):
    """A production operator must reconcile access before the next run."""


class AdminError(RepositoryError):
    """No unambiguous active owner was found."""


class DriveIndex(SupabaseDocumentWriter):
    def __init__(self, owner: str):
        super().__init__()
        try:
            self.configured_owner = str(UUID(owner)) if owner else None
        except ValueError as exc:
            raise AdminError from exc
        self.owner: str | None = None

    def inventory(self, levels: dict[str, str]) -> dict[str, dict[str, Any]]:
        self.owner = None
        selected = f"&user_id=eq.{self.configured_owner}" if self.configured_owner else ""
        admins = self._request(
            "GET",
            "/rest/v1/profiles?role=eq.admin&status=eq.active&select=user_id&limit=2" + selected,
            {},
        )
        if len(admins) != 1:
            raise AdminError
        self.owner = str(UUID(admins[0]["user_id"]))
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
        if not self.owner:
            raise AdminError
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
