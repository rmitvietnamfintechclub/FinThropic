# 0027 Keep vector(768) for MVP and defer halfvec(768) until growth requires it

Status: proposed
Date: 2026-12-04 Decided by: AI/RAG 3 (Minh Long)

## Context

`supabase/migrations/0002_core_tables.sql` stores `768`-dimensional `gemini-embedding-001` embeddings as `vector(768)` (`float4`, `3,076` bytes per row). Issue `#121` (`PBI-020.2`) measures `vector(768)` against `halfvec(768)` (`float16`, `1,540` bytes per row) in `PostgreSQL 17.11` (`en_US.UTF-8` locale) with `pgvector 0.8.6` (`VACUUM FULL`) for retrieval precision (`Recall@5`), score drift, latency, and database size across `5,374` real EBMB chunks and an `18,000`-chunk distinct-vector scaling table. Full tables are recorded in [eval/benchmarks/vector-or-halfvec.md](../../eval/benchmarks/vector-or-halfvec.md).

## Options

1. **Keep `vector(768)` (`float4`) for MVP (chosen):**
   - **Size:** `38.09 MiB` total relation (`7.29` heap, `26.68` TOAST, `4.12` FTS and PK indexes) at `5,374` chunks (`7.6%` of Supabase's `500 MB` free limit), and `121.86 MiB` (`24.4%` of `500 MB`, `52.80 MiB` raw embedding payload) at `18,000` chunks without an HNSW index.
   - **Precision and latency:** `72.5%` vector and Hybrid `Recall@5`, `97.5%` vector `Recall@20`, `0.3833` Hybrid `MRR` (matching `eval/baseline.json`), `1/50` gate misclassifications, `18.36 ms` p50 exact scan (`60.70 ms` at `18,000` distinct chunks). Requires zero schema, migration, or worker changes.
2. **Migrate `chunks.embedding` and `search_chunks_vector` to `halfvec(768)` (`float16`):**
   - **Size:** reduces `chunks` total size by `10.12 MiB` (`-26.6%`, to `27.97 MiB`) at `5,374` chunks and `32.63 MiB` (`-26.8%`, to `89.23 MiB`) at `18,000` chunks without HNSW, and halves HNSW index size (`20.95` to `10.48 MiB` at `5,374`; `70.18` to `35.09 MiB` at `18,000`).
   - **Precision and latency:** zero measurable retrieval loss (`72.5%` `Recall@5`, `97.5%` `Recall@20`, `0.3833` Hybrid `MRR`, `50/50` identical top-`1` chunk, `max |cos_f32 - cos_f16| = 2.71e-5`, `0` hybrid rank deltas) and `6.5%` to `9.2%` faster exact scan (`16.67 ms` p50 at `5,374`; `56.75 ms` at `18,000`).
   - **Cost:** requires a forward-only schema migration (`ALTER TABLE`, updating `search_chunks_vector` and `replace_document_chunks`), `database.types.ts` regeneration, and vector-cast validation across `ingest/` and `supabase/tests/` while `vector(768)` already fits comfortably inside the `500 MB` free tier.

## Decision

Keep Option 1 (`vector(768)`) for MVP and add no migration in `#121`. Adopt `halfvec(768)` via a dedicated forward-only migration only if corpus growth approaches the `500 MB` free database limit or when an HNSW index becomes necessary.

## Consequences

- **Zero churn for Sprint 3:** Existing migrations (`0002`, `0007`, `0008` to `0010`), `ingest/` writes, and `SupabaseSearchRepository` stay untouched, using `7.6%` of the `500 MB` database limit at `5,374` chunks (`24.4%` at `18,000`).
- **Pre-validated scale lever:** `halfvec(768)` is confirmed lossless (`max |diff| = 2.71e-5`, `0` rank changes) and saves `26.6%` to `26.8%` of table storage (`50.0%` of HNSW index storage) without re-calling the embedding API, because existing `vector(768)` rows cast directly via `embedding::halfvec(768)`.
