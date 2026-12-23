"""Tests for #129 and #130: the worker drains the upload queue."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pymupdf
import pytest

import worker
from ai.embedder import FakeEmbedder
from repositories.documents import FakeDocumentWriter, RepositoryError
from repositories.queue import QueuedFile, UploadQueue
from worker import MISSING_FILE, drain, local_name


def pdf(text: str) -> bytes:
    doc = pymupdf.open()  # type: ignore[no-untyped-call]
    doc.new_page().insert_textbox(pymupdf.Rect(72, 72, 520, 700), text)  # type: ignore[no-untyped-call]
    return bytes(doc.tobytes())  # type: ignore[no-untyped-call]


FIRST = pdf("The membership fee of the club is paid once every semester by each member.")
OTHER = pdf("Room bookings go through the Student Activities Officer two weeks ahead.")


def queued(key: str, name: str = "a.pdf", level: str = "member") -> QueuedFile:
    return QueuedFile(key, name, f"{key}/a.pdf", level, "batch-1")


class FakeQueue(FakeDocumentWriter):
    """The queue in memory. `late` arrives while the first files are being indexed."""

    def __init__(self, files: list[QueuedFile], storage: dict[str, bytes]) -> None:
        super().__init__()
        self.files = files
        self.late: list[QueuedFile] = []
        self.storage = storage
        self.refreshed: list[str] = []

    def waiting(self, stale_after_seconds: int) -> list[QueuedFile]:
        done = {key for key, state in self.states.items() if state.status != "processing"}
        found = [file for file in self.files if file.document_id not in done]
        self.files += self.late
        self.late = []
        return found

    def download(self, storage_path: str, target: Path) -> None:
        if storage_path not in self.storage:
            raise RepositoryError("storage answered 404")
        target.write_bytes(self.storage[storage_path])

    def same_content(self, file: QueuedFile, content_hash: str) -> str | None:
        for other in self.files:
            state = self.states.get(other.document_id)
            if (
                other.document_id != file.document_id
                and other.access_level == file.access_level
                and state is not None
                and state.status == "ready"
                and state.content_hash == content_hash
            ):
                return other.name
        return None

    def refresh_batch(self, batch_id: str) -> None:
        self.refreshed.append(batch_id)

    def status(self, key: str) -> str:
        return self.states[key].status


@pytest.fixture(autouse=True)
def paid_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_PAID_API_KEY", "k")


def test_each_file_ends_ready_or_failed_and_one_bad_file_stops_nothing() -> None:
    queue = FakeQueue(
        [queued("bad"), queued("gone"), queued("good")],
        {"bad/a.pdf": b"not a pdf", "good/a.pdf": FIRST},
    )

    assert drain(queue, FakeEmbedder()) == (1, 2)

    assert [queue.status(key) for key in ("bad", "gone", "good")] == ["failed", "failed", "ready"]
    assert ("gone", MISSING_FILE) in queue.failures
    assert queue.refreshed == ["batch-1"]


def test_a_file_that_arrives_during_the_run_is_indexed_too() -> None:
    queue = FakeQueue([queued("one")], {"one/a.pdf": FIRST, "two/a.pdf": OTHER})
    queue.late = [queued("two")]

    assert drain(queue, FakeEmbedder()) == (2, 0)


def test_the_first_copy_is_kept_and_the_second_says_so() -> None:
    queue = FakeQueue(
        [queued("one", "Rules.pdf"), queued("two", "Rules copy.pdf")],
        {"one/a.pdf": FIRST, "two/a.pdf": FIRST},
    )

    assert drain(queue, FakeEmbedder()) == (1, 1)

    assert queue.failures == [("two", "The same as “Rules.pdf”. The first copy is kept.")]


def test_the_same_file_at_another_level_is_not_a_copy() -> None:
    queue = FakeQueue(
        [queued("one", level="ebmb"), queued("two", level="member")],
        {"one/a.pdf": FIRST, "two/a.pdf": FIRST},
    )

    assert drain(queue, FakeEmbedder()) == (2, 0)


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Quy chế tài chính.PDF", "Quy chế tài chính.pdf"),
        ("a/b.docx", "a_b.docx"),
    ],
)
def test_the_real_name_becomes_the_title(name: str, expected: str) -> None:
    assert local_name(name) == expected


def test_a_long_vietnamese_name_fits_the_file_system(tmp_path: Path) -> None:
    (tmp_path / local_name("ế" * 190 + ".pdf")).write_bytes(b"x")


def test_the_queue_asks_for_unlocked_and_dead_files_but_never_drive_ones(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://db.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_x")
    seen: list[str] = []

    def transport(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        seen.append(url)
        return 200, []

    assert UploadQueue(transport).waiting(1800) == []
    assert "status=eq.processing" in seen[0]
    assert "processing_started_at.is.null,processing_started_at.lt." in seen[0]
    assert "storage_path=not.like.drive:*" in seen[0]


def test_the_batch_is_counted_from_its_rows(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://db.test")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_x")
    written: list[dict[str, Any]] = []

    def transport(
        method: str, url: str, body: dict[str, Any], headers: dict[str, str]
    ) -> tuple[int, Any]:
        if method == "PATCH":
            written.append(body)
            return 204, {}
        return 200, [{"status": "ready"}, {"status": "ready"}, {"status": "failed"}]

    UploadQueue(transport).refresh_batch("batch-1")
    assert written == [{"done_count": 2, "failed_count": 1}]


def test_main_writes_counts_only(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    queue = FakeQueue([queued("one", "Private name.pdf")], {"one/a.pdf": FIRST})
    monkeypatch.setattr(worker, "UploadQueue", lambda: queue)
    monkeypatch.setattr("pipeline.EmbedStep", lambda *_: worker_embed_step())
    worker.main()
    assert summary.read_text() == "Ready: 1, failed: 0\n"


def worker_embed_step() -> Any:
    from steps.embed import EmbedStep

    return EmbedStep(FakeEmbedder())
