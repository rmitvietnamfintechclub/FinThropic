# Vector Precision Benchmark: `vector(768)` versus `halfvec(768)` (`#121`, `PBI-020.2`)

Date: 2026-12-04
Baseline commit: `5b94110`
Corpus: `5,374` real EBMB chunks (`300` tokens, `20%` overlap, pipeline `v3`) and `18,000`-row distinct-vector scaling table (`5,374` real vectors plus perturbed normalized variants)
Engine: `PostgreSQL 17.11` (`en_US.UTF-8` locale) with `pgvector 0.8.6` (`unaccent`, `VACUUM FULL` before size measurement)

## 1. Storage Overhead (`VACUUM FULL`)

Each comparison table mirrors `public.chunks` search payload (`id`, `document_id`, `document_name`, `page`, `text`, `embedding`, generated `fts` and `fts_unaccent`, PK + two GIN indexes; the `18,000`-row scaling table omits `document_name`). `vector(768)` (`3,076` bytes per embedding) exceeds PostgreSQL's `~2 KB` tuple TOAST threshold and is stored out-of-line in TOAST, whereas `halfvec(768)` (`1,540` bytes per embedding) halves both raw embedding payload and HNSW index size.

| Corpus Scale    | Type           | Avg Embedding (`B`) | Heap (`MiB`) | TOAST (`MiB`) | FTS + PK Indexes (`MiB`) | Total No HNSW (`MiB`) | HNSW Index (`MiB`) | Total With HNSW (`MiB`) |
| --------------- | -------------- | ------------------: | -----------: | ------------: | -----------------------: | --------------------: | -----------------: | ----------------------: |
| `5,374` chunks  | `vector(768)`  |             3,076.0 |         7.29 |         26.68 |                     4.12 |             **38.09** |              20.95 |                   59.04 |
| `5,374` chunks  | `halfvec(768)` |    1,540.3 (-49.9%) |         7.81 |         16.03 |                     4.13 |    **27.97 (-26.6%)** |     10.48 (-50.0%) |          38.45 (-34.9%) |
| `18,000` chunks | `vector(768)`  |             3,076.0 |        24.02 |         87.41 |                    10.43 |            **121.86** |              70.18 |                  192.04 |
| `18,000` chunks | `halfvec(768)` |    1,540.3 (-49.9%) |        25.68 |         53.09 |                    10.46 |    **89.23 (-26.8%)** |     35.09 (-50.0%) |         124.32 (-35.3%) |

Free-tier headroom against Supabase's `500 MB` database limit:

- At `5,374` chunks without HNSW: `38.09 MiB` (`7.6%` of `500 MB`) with `vector(768)` vs `27.97 MiB` (`5.6%`) with `halfvec(768)`, saving `10.12 MiB`.
- At `18,000` chunks without HNSW: `121.86 MiB` (`24.4%` of `500 MB`) with `vector(768)` vs `89.23 MiB` (`17.8%`) with `halfvec(768)`, saving `32.63 MiB`. Note that raw `vector(768)` payload at `18,000` rows is `52.80 MiB` (`55.4 MB`), matching the `~55 MB` estimate in `#121`.
- If an HNSW index (`m = 16, ef_construction = 64`) is ever added at `18,000` chunks, `halfvec` cuts the HNSW index in half (`70.18 MiB` to `35.09 MiB`, saving `35.09 MiB` on the index and `67.72 MiB` total).

## 2. Retrieval Precision and Latency (`5,374` Chunks, `40` Tuning + `10` No-Answer)

| Metric                                       |   `vector(768)` (`float4`) | `halfvec(768)` (`float16`) |         Delta |
| -------------------------------------------- | -------------------------: | -------------------------: | ------------: |
| Vector-only `Recall@1` (`n = 40`)            |                      17.5% |                      17.5% |        0.0 pp |
| Vector-only `Recall@5` (`n = 40`)            |                  **72.5%** |                  **72.5%** |    **0.0 pp** |
| Vector-only `Recall@20` (`n = 40`)           |                      97.5% |                      97.5% |        0.0 pp |
| Vector-only `MRR`                            |                     0.4276 |                     0.4276 |        0.0000 |
| Hybrid RRF `Recall@1` (`n = 40`)             |                      20.0% |                      20.0% |        0.0 pp |
| Hybrid RRF `Recall@5` (`n = 40`)             |                  **72.5%** |                  **72.5%** |    **0.0 pp** |
| Hybrid RRF `Recall@6` (`n = 40`)             |                      72.5% |                      72.5% |        0.0 pp |
| Hybrid RRF `MRR`                             |                     0.3833 |                     0.3833 |        0.0000 |
| `bestCutoff` misclassified (`n = 50`)        | 1 / 50 (cutoff `0.707460`) | 1 / 50 (cutoff `0.707460`) |             0 |
| Exact scan p50 / p95 (`5,374` chunks, `ms`)  |              18.36 / 18.93 |              16.67 / 17.24 | -9.2% / -8.9% |
| Exact scan p50 / p95 (`18,000` chunks, `ms`) |              60.70 / 62.00 |              56.75 / 58.18 | -6.5% / -6.2% |

Top-`k` ranking and similarity agreement across all `50` questions:

- Identical top-`1` chunk: `50 / 50` (`100.0%`).
- Identical top-`5` rank order: `49 / 50` (`98.0%`).
- Mean top-`20` Jaccard overlap: `0.9990`.
- Per-question Hybrid RRF deltas: `0` improved, `0` regressed.
- Top-`1` cosine drift (`|cos_f32 - cos_f16|`): `mean = 1.17e-5`, `max = 2.71e-5` (four orders of magnitude smaller than the `~0.01` separation gap around the relevance cutoff).

## 3. Summary

`halfvec(768)` matches `vector(768)` on every retrieval metric (`Recall@1`, `Recall@5`, `Recall@20`, `MRR`, and `1/50` gate separation), runs `6.5%` to `9.2%` faster on single-table sequential scans due to lower TOAST and memory bandwidth, and saves `10.12 MiB` (`-26.6%`) at `5,374` chunks and `32.63 MiB` (`-26.8%`) at `18,000` chunks (`-50.0%` on HNSW indexes). However, `vector(768)` without HNSW already uses only `7.6%` (`38.09 MiB`) of Supabase's `500 MB` limit at the real corpus size and `24.4%` (`121.86 MiB`) at `18,000` chunks, and keeping `vector(768)` avoids a schema and RPC type migration across `supabase/migrations/`, `ingest/`, and `database.types.ts` during Sprint 3.
