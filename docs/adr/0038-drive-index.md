# 0038 Index approved Drive files without storing a second copy

Status: accepted
Date: 2026-12-15   Decided by: Project Leader

## Context

The initial club index includes private documents and yearly social exports. Chat citations read authorized passages and locations from Postgres. They do not serve original files. Requiring a second copy of each file adds storage and another lifecycle to manage.

## Options

- The bulk loader in #387 copies files to the private bucket. That supports workers that need a stored object and requires an operator to keep a manifest.
- A protected GitHub Actions job can read Drive, use the existing worker directly and retain only the searchable index. Rebuilding requires access to Drive.

## Decision

Use the second option for the curated Drive list. Keep bucket-based uploads separate. The operator selects preview or indexing, sets a per-run embedding ceiling and obtains production approval. The release owner still decides when to change the website connection.

A stable UUID derived from each Drive ID lets retries find the same document. The required unique `documents.storage_path` field carries a non-downloadable `drive:<uuid>:<revision digest>` marker, initially ending in `:pending`. The digest covers the Drive version, title, type, tab, model and pipeline version. Search and citations continue to use the document and chunk IDs and the existing access policies.

## Consequences

- No new database migration or bucket objects. Any future code that downloads or deletes originals must distinguish Drive markers from Storage paths.
- Postgres still contains private text, vectors and metadata. Access to the sheet controls what is indexed. Restrict editors and review the sheet before approving.
- This job does not mirror deletions or change access levels. Existing rows remain readable under their existing policies until an authorized operator reconciles them. Never run both loaders over the same collection.
- The indexer replaces chunks per document. Reindexing can invalidate old chunk citations. Keep the existing upload worker and its trigger separate.

See the [operator checklist](../drive-index.md).
