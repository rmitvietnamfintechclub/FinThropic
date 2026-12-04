# 0028 Keep exact sequential vector search and add no HNSW index

Status: proposed
Date: 2026-12-04 Decided by: AI/RAG 3 (Minh Long)

## Context

`supabase/migrations/0007_search_vector.sql` runs `search_chunks_vector` as an exact sequential scan over `chunks.embedding vector(768)` with Row Level Security (`0005_read_by_level.sql`) applied inside the same query. Issue `#122` (`PBI-020.3`, AC2 and AC3) tests whether exact search meets the latency target (`p90 < 150 ms`, under `10%` of the `1,375 ms` p95 baseline in `eval/baseline.json`) at the real EBMB corpus size (`5,374` chunks across `418` files) and at an `18,000`-chunk distinct-vector horizon in `PostgreSQL 17.11` (`pgvector 0.8.6`), or whether an HNSW index is needed. Full tables are recorded in [eval/benchmarks/exact-or-hnsw.md](../../eval/benchmarks/exact-or-hnsw.md).

## Options

1. **Keep exact sequential scan (`0007_search_vector.sql`, no HNSW index) (chosen):**
   - **Latency:** `p50 = 19.50 ms`, `p90 = 19.94 ms`, `p95 = 20.06 ms` at `5,374` chunks with RLS enabled (`EXPLAIN ANALYZE` `p50 = 19.41 ms`), `p50 = 1.24 ms` (`p90 = 1.38 ms`) under `10.6%` `member` RLS filtering, and `p50 = 67.11 ms`, `p90 = 67.88 ms`, `p95 = 68.22 ms` at `18,000` distinct chunks with full table payload and `documents` join (`2.4%` and `8.1%` of `842 ms` baseline median; `1.5%` and `4.9%` of `1,375 ms` baseline p95).
   - **Recall and storage:** `100%` exact nearest neighbors (`72.5%` vector `Recall@5`, `97.5%` `Recall@20`, `0.428` `MRR`), zero degradation under any Row Level Security filter (`member` vs `ebmb`), and `0` bytes of extra index storage.
2. **Add an HNSW index (`vector_cosine_ops`, `m = 16, ef_construction = 64`):**
   - **Latency:** `0.59 ms` (`ef_search = 40`) to `0.83 ms` (`ef_search = 100`) unfiltered at `5,374` chunks (`0.60 ms` to `0.85 ms` at `18,000` chunks), and `1.08 ms` p50 (`2.51 ms` p95) under `10.6%` `member` filtering with `hnsw.iterative_scan = relaxed_order` (`pgvector 0.8.6`).
   - **Cost and failure modes:** consumes `20.95 MiB` at `5,374` chunks (`70.18 MiB` at `18,000` chunks), drops unfiltered vector `Recall@5` from `72.5%` to `65.0%` (`ef_search = 40`) and `67.5%` (`ef_search = 100`), drops `Recall@20` from `97.5%` to `87.5%` / `92.5%`, and under default `hnsw.iterative_scan = off` collapses `10.6%`-selective `member` RLS queries to `4.38` rows on average (`min = 0` rows, `0.216` recall vs exact).

## Decision

Keep Option 1: retain exact sequential vector search in `supabase/migrations/0007_search_vector.sql` and add no HNSW index (AC3 holds).

## Consequences

- **Zero index bloat and zero filtered-recall risk:** Saves `20.95 MiB` (`70.18 MiB` at `18,000` chunks) inside Supabase's `500 MB` free limit and guarantees `100%` recall for both `member` and `ebmb` queries without requiring per-session `hnsw.iterative_scan` tuning.
- **Re-check trigger:** Local benchmarks exclude hosted Supabase Cloud network RTT and shared-CPU contention; monitor `messages.duration_ms` in pilot and re-benchmark HNSW (`halfvec(768)` per ADR `0027` plus `hnsw.iterative_scan = relaxed_order` on `pgvector >= 0.8.0` and raised `ef_search`) only if the corpus exceeds `30,000` chunks or exact-search `p90` exceeds `150 ms`.
