# 0042 Index uploads with a GitHub Actions worker and the documents table as the queue

Status: accepted
Date: 2026-12-23   Decided by: Project Leader

## Context
An Admin's upload reached Storage, then nothing indexed it: the parser, chunker and embedder are Python (`ingest/`) and the site is a Next.js app on Vercel Hobby, whose functions stop long before a large PDF is embedded. The club has no server and no budget for one. #129 needs a worker that starts after an upload, and #130 needs a failed file to run again.

## Options
- **(a) Run Python in a Vercel function:** one platform, but the time limit cuts off large files.
- **(b) A small always-on server with a queue:** starts at once, but costs money every month and someone must maintain it.
- **(c) A GitHub Actions workflow, with the rows of `documents` as the queue:** free for a public repository, and the Drive index already runs this way (ADR 0038). A run takes up to a minute to start.

## Decision
(c). A document waits when its status is `processing` and nobody holds its lock (`processing_started_at` is null), or the lock is older than 30 minutes. No new table and no migration: `acquire_processing_lock` already accepts such a row.

- "Upload done" and Retry set the status, then ask GitHub to start `.github/workflows/ingest.yml`. The request needs `INGEST_DISPATCH_TOKEN`. Without it, or when GitHub refuses, the same workflow finds the file on its five-minute schedule, so a failed start loses nothing.
- A copy is refused twice: before the upload by name, level and size, and in the worker by content hash at the same level. Files at different levels are never copies of each other, because keeping only one would change who can read it.

## Consequences
- A file is usually ready some minutes after the upload, not seconds. GitHub may delay a scheduled run when it is busy.
- The workflow's environment names the project it works on. When the site moves to the production database, it must move too, to an environment without a required reviewer (the `production` environment has one, so every run would wait).
- GitHub turns schedules off after 60 days without activity in a public repository; the dispatch still works.
- Actions logs are public, so the worker's output is dropped and only counts are shown. A file's reason for failing is on the documents screen.
