# Exact Vector Search versus HNSW Benchmark (`#122`, `PBI-020.3`)

Date: 2026-12-04
Baseline commit: `5b94110`
Corpus: `5,374` real EBMB chunks across `418` documents (`300` tokens, `20%` overlap, pipeline `v3`) and an `18,000`-row distinct-vector scaling table with full `chunks` schema (`text`, `fts`, `fts_unaccent`, `documents` join, `VACUUM FULL`)
Engine: `PostgreSQL 17.11` (`en_US.UTF-8` locale) with `pgvector 0.8.6` (`SELECT extversion FROM pg_extension WHERE extname = 'vector'` returned `0.8.6`, supporting `hnsw.iterative_scan` from `0.8.0+`)

## 1. Test Setup

`supabase/migrations/0007_search_vector.sql` executes `search_chunks_vector(query_embedding, match_count)` as `security invoker` over `public.chunks` (`embedding <=> query_embedding`, `LIMIT 20` in `search.step.ts`) with Row Level Security (`0005_read_by_level.sql`) enforced inside the same SQL query.

We ran `2` warmup passes followed by `5` measured passes (`250` timed queries at `5,374` chunks; `1` warmup + `3` passes = `150` queries at `18,000` chunks) across all `50` real query embeddings (`40` tuning + `10` no-answer) and captured `EXPLAIN (ANALYZE, BUFFERS)` execution times on `10` queries per configuration (`workersLaunched = 0`, single-process execution). To measure Row Level Security filtering at `10.6%` selectivity, we marked `570 / 5,374` chunks as `access_level = 'member'` and timed exact sequential scan as well as HNSW under `hnsw.iterative_scan = off` (default) and `hnsw.iterative_scan = relaxed_order` (`pgvector 0.8.6`).

## 2. Exact Search versus HNSW at `5,374` Chunks (Real Corpus)

| Mode (`m = 16, ef_construction = 64`) | Index Size (`MiB`) | `min` (`ms`) | `p50` (`ms`) | `p90` (`ms`) | `p95` (`ms`) | `EXPLAIN p50 / p95` (`ms`) | Top-`20` Overlap vs Exact | Vector `R@1` | Vector `R@5` | Vector `R@20` | Vector `MRR` |
| ------------------------------------- | -----------------: | -----------: | -----------: | -----------: | -----------: | -------------------------: | ------------------------: | -----------: | -----------: | ------------: | -----------: |
| **Exact scan (RLS, `0007`)**          |           **0.00** |        18.84 |    **19.50** |    **19.94** |    **20.06** |              19.41 / 22.23 |                 **1.000** |    **17.5%** |    **72.5%** |     **97.5%** |    **0.428** |
| HNSW (`ef_search = 40`)               |              20.95 |         0.35 |         0.59 |         0.71 |         0.76 |                0.43 / 0.58 |                     0.839 |        15.0% |        65.0% |         87.5% |        0.384 |
| HNSW (`ef_search = 100`)              |              20.95 |         0.51 |         0.83 |         0.99 |         1.09 |                0.68 / 1.05 |                     0.899 |        17.5% |        67.5% |         92.5% |        0.407 |

95% Wilson score confidence intervals on `40` tuning questions (`Vector-only`): exact `Recall@5 = 29/40 = 72.5%` (`[57.2%, 83.9%]`), `Recall@20 = 39/40 = 97.5%` (`[87.1%, 99.6%]`); HNSW (`ef_search = 40`) drops to `26/40 = 65.0%` (`-7.5 pp`) at `Recall@5` and `35/40 = 87.5%` (`-10.0 pp`) at `Recall@20`, and `ef_search = 100` still loses `5.0 pp` (`27/40 = 67.5%` `Recall@5`, `37/40 = 92.5%` `Recall@20`).

### Row Level Security (`member`, `570 / 5,374 = 10.6%` Accessible Chunks)

| Mode (`LIMIT 20`, `ef_search = 40`)     | Avg Rows Returned | Min Rows Returned | Top-`20` Recall vs Exact | `p50` (`ms`) | `p90` (`ms`) | `p95` (`ms`) |
| --------------------------------------- | ----------------: | ----------------: | -----------------------: | -----------: | -----------: | -----------: |
| **Exact scan (`10.6%` filter)**         |         **20.00** |            **20** |                **1.000** |     **1.24** |     **1.38** |     **1.43** |
| HNSW (`iterative_scan = off`)           |              4.38 |                 0 |                    0.216 |         0.52 |         0.67 |         0.71 |
| HNSW (`iterative_scan = relaxed_order`) |             20.00 |                20 |                    0.951 |         1.08 |         2.19 |         2.51 |

Exact scan under the `10.6%` `member` filter is actually faster at `p90` / `p95` (`1.38` / `1.43 ms`) than `hnsw.iterative_scan = relaxed_order` (`2.19` / `2.51 ms`) because PostgreSQL filters to the `570` eligible rows before computing cosine distances. Under default `hnsw.iterative_scan = off`, filtered HNSW returns only `4.38` rows on average (`0` rows on at least one query) and `21.6%` of exact top-`20` chunks because `ef_search = 40` graph traversal stops before filtering.

## 3. Scaling Test at `18,000` Distinct Chunks

| Mode (`m = 16, ef_construction = 64`) | Build Time (`ms`) |        Index Size (`MiB`) | `min` (`ms`) | `p50` (`ms`) | `p90` (`ms`) | `p95` (`ms`) | `EXPLAIN p50 / p95` (`ms`) |
| ------------------------------------- | ----------------: | ------------------------: | -----------: | -----------: | -----------: | -----------: | -------------------------: |
| **Exact scan (`vector(768)`)**        |             **0** |                  **0.00** |        65.85 |    **67.11** |    **67.88** |    **68.22** |              67.11 / 71.86 |
| HNSW (`ef_search = 40`)               |             3,260 | 70.18 (`35.09` `halfvec`) |         0.39 |         0.60 |         0.74 |         0.80 |                0.42 / 0.62 |
| HNSW (`ef_search = 100`)              |             3,260 | 70.18 (`35.09` `halfvec`) |         0.62 |         0.85 |         1.10 |         1.21 |                0.70 / 1.02 |

Even at `18,000` chunks (`3.35x` the current EBMB corpus) with full `chunks` payload and `documents` join, single-process exact sequential scan `p90` is `67.88 ms` (`p95 = 68.22 ms`), well below the `150 ms` AC3 target (`8.1%` of `842 ms` median and `4.9%` of `1,375 ms` p95 baseline latency in `eval/baseline.json`). Note that localhost SSD PostgreSQL excludes hosted Supabase network RTT and shared-CPU contention, so production query times should still be checked via `messages.duration_ms` during pilot.

## 4. Summary

1. Exact search passes AC3 cleanly (`p50 = 19.50 ms`, `p90 = 19.94 ms`, `p95 = 20.06 ms` at `5,374` chunks; `1.38 ms` `p90` for `member` queries; `67.88 ms` `p90` at `18,000` distinct chunks, all under the `150 ms` target).
2. Adding an HNSW index now would cost `20.95 MiB` (`70.18 MiB` at `18,000` chunks), degrade unfiltered `Recall@5` by `5.0` to `7.5 pp`, and require `hnsw.iterative_scan = relaxed_order` (`pgvector >= 0.8.0`) to prevent Row Level Security filters from truncating `member` results.
3. No HNSW index is added in `supabase/migrations/`.
