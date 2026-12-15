"""Index the approved Drive list with python -m drive_import from ingest/."""

from __future__ import annotations

import hashlib
import logging
import os
import re
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path
from typing import Any

import httpx

from ai.embedder import GeminiEmbedder, paid_api_key
from config import PIPELINE_VERSION, require_env
from drive_import.budget import MAX_NANODOLLARS, Budget, BudgetError
from drive_import.source import Drive, Source, credentials
from models.chunk import Context
from pipeline import run
from repositories.drive_index import AdminError, DriveIndex, ReconcileError
from steps.chunk import ChunkStep
from steps.dedupe import DedupeStep
from steps.embed import EmbedStep
from steps.enrich import EnrichStep
from steps.parse import ParseStep
from steps.store import StoreStep, is_unchanged, sha256_file
from text_budget import estimate_tokens

MODEL = "google:gemini-embedding-001"


def live_budget(mode: str, requested: str, ceiling: str) -> Budget | None:
    if mode == "preview":
        return None
    if (
        mode != "index"
        or not requested.isdecimal()
        or not ceiling.isdecimal()
        or not 0 < int(requested) <= int(ceiling)
    ):
        raise ValueError("set a positive run limit within the environment ceiling")
    return Budget(int(requested))


def marker(s: Source, meta: dict[str, Any]) -> str:
    revision = "|".join([meta["version"], s.name, s.kind, s.tab, MODEL, PIPELINE_VERSION])
    return f"drive:{s.document_id}:" + hashlib.sha256(revision.encode()).hexdigest()


def prepare(s: Source, path: Path) -> Context:
    ctx = Context(s.document_id, str(path), title=Path(s.name).stem)
    for step in (ParseStep(), ChunkStep(), DedupeStep(), EnrichStep()):
        ctx = step.run(ctx)
    if not ctx.chunks:
        raise ValueError("no readable text")
    return ctx


class Importer:
    def __init__(self, drive: Drive, index: DriveIndex | None, budget: Budget | None):
        if (index is None) != (budget is None):
            raise ValueError("invalid mode")
        self.drive = drive
        self.index = index
        self.budget = budget
        self.stats: Counter[str] = Counter()
        self.failures: list[str] = []
        if budget:
            self.embedder = GeminiEmbedder(
                paid_api_key(), model=MODEL, transport=budget, texts_per_day=100000
            )

    def execute(self, sheet: str) -> None:
        sources, self.stats["unsupported"] = self.drive.sources(sheet)
        self.stats["supported"] = len(sources)
        existing = (
            self.index.inventory({s.document_id: s.level for s in sources}) if self.index else {}
        )
        # Prefer an existing representative when the operator reorders two identical copies.
        sources.sort(key=lambda s: s.document_id not in existing)
        seen = set()
        for s in sources:
            old = existing.get(s.document_id)
            try:
                meta = self.drive.metadata(s)
                checksum = meta.get("sha256Checksum")
                duplicate = (s.tab, s.kind, checksum)
                if checksum and duplicate in seen and not old:
                    self.stats["duplicates"] += 1
                    continue
                version = marker(s, meta)
                if (
                    old
                    and old["status"] == "ready"
                    and old["storage_path"] == version
                    and old["chunks"][0]["count"]
                ):
                    self.stats["unchanged"] += 1
                    self.stats["ready_chunks"] += old["chunks"][0]["count"]
                    self.stats[s.level] += 1
                else:
                    with tempfile.TemporaryDirectory() as tmp:
                        path = self.drive.download(s, meta, Path(tmp))
                        self.process(s, path, old)
                    if self.index:
                        count = self.index.verify(s.document_id, s.name, s.kind, s.level, version)
                        self.stats["ready_chunks"] += count
                        self.stats["verified"] += 1
                    self.stats[s.level] += 1
                seen.add(duplicate)
            except BudgetError:
                self.stats["budget_stops"] += 1
                break
            except Exception as exc:
                self.stats["failed"] += 1
                self.failures.append(f"{s.tab} row {s.line} ({type(exc).__name__})")
                if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 401:
                    raise

    def process(self, s: Source, path: Path, old: dict[str, Any] | None) -> None:
        # Metadata changes can bump the Drive version without changing any embedding input.
        digest = sha256_file(str(path)) if self.index else None
        if (
            self.index
            and old
            and old["name"] == s.name
            and is_unchanged(
                self.index.get_document_state(s.document_id), digest, MODEL, PIPELINE_VERSION
            )
        ):
            return
        ctx = prepare(s, path)
        ctx.content_hash = digest
        self.stats["source_bytes"] += path.stat().st_size
        self.stats["planned_chunks"] += len(ctx.chunks)
        self.stats["estimated_tokens"] += sum(estimate_tokens(t) for t in ctx.embed_texts)
        if not self.index or not self.budget:
            return
        self.budget.check(len(ctx.chunks))
        if old is None:
            self.index.create(s.document_id, s.name, s.kind, s.level)
        result = run(
            ctx,
            steps=[EmbedStep(self.embedder), StoreStep(self.index)],
            writer=self.index,
            embedding_model=self.embedder.model,
            force_reindex=True,  # Already checked content and title above.
        )
        if result.skipped == "processing":
            raise RuntimeError("document busy")

    def report(self) -> str:
        rows = ["### Drive index" if self.index else "### Drive preview (full list, no writes)"]
        for key in (
            "supported",
            "unsupported",
            "duplicates",
            "unchanged",
            "verified",
            "member",
            "ebmb",
            "failed",
            "budget_stops",
            "source_bytes",
            "planned_chunks",
            "ready_chunks",
            "estimated_tokens",
        ):
            rows.append(f"- {key.replace('_', ' ')} = {self.stats[key]}")
        rows.append(f"- Estimated first pass USD {self.stats['estimated_tokens'] * 0.15 / 1e6:.6f}")
        rows.append(
            f"- First pass ceiling USD {self.stats['planned_chunks'] * MAX_NANODOLLARS / 1e9:.6f}"
        )
        if self.budget:
            rows.append(f"- Reserved including retries USD {self.budget.reserved / 1e9:.6f}")
        rows.append(
            f"- Ready vector payload MiB {self.stats['ready_chunks'] * 768 * 4 / 2**20:.2f}"
        )
        return "\n".join(rows + [f"- Check {x}" for x in self.failures[:50]])


def main() -> int:
    logging.disable(logging.CRITICAL)
    job = None
    stage = "configuration"
    started = time.monotonic()
    status = 1
    try:
        budget = live_budget(
            require_env("IMPORT_MODE"), os.getenv("RUN_CENTS", ""), os.getenv("MAX_CENTS", "")
        )
        index = None
        if budget:
            if (
                os.getenv("GITHUB_RUN_ATTEMPT") != "1"
                or os.getenv("GITHUB_REF") != "refs/heads/main"
            ):
                raise ValueError("dispatch a new approved run to resume")
            project = require_env("SUPABASE_PROJECT_ID")
            if not re.fullmatch(r"[a-z0-9]+", project):
                raise ValueError("hosted production project required")
            os.environ["SUPABASE_URL"] = f"https://{project}.supabase.co"
            require_env("SUPABASE_SECRET_KEY")
            index = DriveIndex(os.getenv("ADMIN_PROFILE_ID", ""))
        with httpx.Client(timeout=90, transport=httpx.HTTPTransport(retries=2)) as client:
            job = Importer(Drive(client, credentials()), index, budget)
            stage = "file list, permissions or database preflight"
            job.execute(require_env("DRIVE_SHEET_ID"))
            status = int(bool(job.failures or job.stats["budget_stops"]))
            stage = "file processing or budget"
    except AdminError:
        stage = "ADMIN_PROFILE_ID must select one active admin when there is no unique default"
    except ReconcileError:
        stage = "removed Drive sources or changed levels. Reconcile them before retrying"
    except Exception as exc:
        # No exception messages: they may contain a request, credential or source text.
        stage += f" ({type(exc).__name__})"
    summary = job.report() if job else "### Drive import"
    if status:
        summary += f"\n\nIncomplete. Check {stage}."
    summary += f"\n\nElapsed {time.monotonic() - started:.1f} seconds.\n"
    with Path(require_env("GITHUB_STEP_SUMMARY")).open("a") as handle:
        handle.write(summary)
    return status


if __name__ == "__main__":
    sys.exit(main())
