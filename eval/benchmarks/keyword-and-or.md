# Keyword AND versus OR Benchmark (`#121`, `PBI-020.2`)

Date: 2026-12-04
Baseline commit: `5b94110`
Corpus: `5,374` chunks across `418` EBMB documents (`300` tokens, `20%` overlap, pipeline `v3`)
Engine: `PostgreSQL 17.11` (`en_US.UTF-8` locale, matching Supabase Postgres and `PGlite` `C.UTF-8`) with `unaccent` (`0002_core_tables.sql` and `0006_search_keyword.sql`) and Row Level Security (`0005_read_by_level.sql`)

## 1. Test Setup

`supabase/migrations/0006_search_keyword.sql` builds keyword queries in `keyword_tsquery(question)` by tokenizing with `to_tsvector('simple', ...)`, removing stop words from `search_stop_words()`, stripping diacritics with `immutable_unaccent`, and joining the remaining lexemes with `OR` (`tsquery_or_agg`).

We compared four SQL query operators over the identical `chunks.fts_unaccent` GIN index and `ts_rank_cd` ranker:

1. **`OR` (current baseline, `0006_search_keyword.sql`):** `tsquery_or_agg` after stop-word removal and `immutable_unaccent`.
2. **`AND` (stop-word filtered):** `tsquery_and_agg` over the exact same stop-word-filtered, unaccented lexemes.
3. **`AND` (raw `plainto_tsquery`):** `plainto_tsquery('simple', immutable_unaccent(query))` without stop-word removal.
4. **`AND`-first with `OR` fallback (`and_then_or`):** matches `OR`, sorting chunks that satisfy `AND` ahead of `OR`-only matches ordered by `ts_rank_cd`.

We also included `Vector-only` (`search_chunks_vector(20)` passed through `mergeRrf` with an empty keyword list) as a reference point, because any keyword strategy that returns `0` rows causes Hybrid RRF (`k = 60`, top-`6` merge) to collapse to `Vector-only`.

Datasets evaluated (stored exclusively in git-ignored `fixtures/private/eval/`):

- **Official `50` questions (`40` tuning + `10` no-answer):** natural user questions containing `3` to `18` lexemes after stop-word removal (`median = 10`). Note that all `22` Vietnamese tuning questions target English rulebook PDFs, so keyword overlap on the tuning set measures English and cross-lingual lexical hits.
- **Grounded Vietnamese `vi_corpus` (`N = 20`):** in-language Vietnamese queries targeting Vietnamese corpus chunks, evaluated in paired forms with and without tone marks (`12` natural questions and `8` short keyword queries).

## 2. Official `50`-Question Results (`40` Tuning + `10` No-Answer)

| Query Mode                  | Zero-Result (All `50`) | Zero-Result (`40` Ans / `10` No-Ans) | KW `R@1` |  KW `R@5` | KW `R@20` |  KW `MRR` | Hybrid `R@1` | Hybrid `R@5` | Hybrid `R@6` | Hybrid `MRR` | SQL p50 (`ms`) | SQL p95 (`ms`) |
| --------------------------- | ---------------------: | -----------------------------------: | -------: | --------: | --------: | --------: | -----------: | -----------: | -----------: | -----------: | -------------: | -------------: |
| **`OR` (baseline, `0006`)** |        **0/50 (0.0%)** |            0/40 (0.0%) / 0/10 (0.0%) | **7.5%** | **17.5%** | **30.0%** | **0.130** |    **20.0%** |    **72.5%** |        72.5% |        0.383 |          18.89 |          31.88 |
| `AND` (filtered)            |          48/50 (96.0%) |       38/40 (95.0%) / 10/10 (100.0%) |     2.5% |      5.0% |      5.0% |     0.033 |        17.5% |        72.5% |        80.0% |        0.416 |           7.75 |           8.45 |
| `AND` (raw `plainto`)       |         50/50 (100.0%) |      40/40 (100.0%) / 10/10 (100.0%) |     0.0% |      0.0% |      0.0% |     0.000 |        17.5% |        72.5% |        80.0% |        0.412 |           7.62 |           8.11 |
| `AND`-first then `OR`       |            0/50 (0.0%) |            0/40 (0.0%) / 0/10 (0.0%) | **7.5%** | **17.5%** | **30.0%** | **0.130** |    **20.0%** |    **72.5%** |        72.5% |        0.379 |          20.46 |          34.94 |
| `Vector-only` (reference)   |                    n/a |                                  n/a |      n/a |       n/a |       n/a |       n/a |        17.5% |        72.5% |        80.0% |        0.412 |          19.50 |          20.06 |

95% Wilson score confidence intervals on `40` tuning questions:

- Keyword-only `Recall@5`: `OR` `7/40 = 17.5%` (`[8.7%, 31.9%]`) vs `AND` (filtered) `2/40 = 5.0%` (`[1.4%, 16.5%]`).
- Hybrid RRF `Recall@5`: `72.5%` (`[57.2%, 83.9%]`) across all modes; `Recall@6` is `72.5%` (`OR`) vs `80.0%` (`[65.2%, 89.5%]`) for `Vector-only` and `AND`.

Why `AND` appears to raise Hybrid `Recall@6` while failing as a keyword retriever:

- On `38 / 40` answerable questions (`95.0%`) and `10 / 10` no-answer questions (`100.0%`), `AND` returns **zero rows** (`48 / 50 = 96.0%` zero-result rate, 95% CI `[86.5%, 98.9%]`). Returning an empty keyword list turns Hybrid RRF into `Vector-only` (`Recall@6 = 80.0%`, `MRR = 0.412`).
- Conversely, `OR` returns `20` chunks on `40 / 40` tuning questions, including `22` Vietnamese questions whose gold passages are English rulebook PDFs. Those `20` Vietnamese statutory and proposal hits outrank vector-only hits ranked `#4` to `#6` in RRF (`T01`, `T03`, `T05`, `T31`, `T37`), pulling `Recall@6` down from `80.0%` to `72.5%`, while helping `2` English questions (`T02`, `T09`) enter top-`6`.
- Switching `OR` to pure `AND` to mask `OR` noise would destroy exact lexical fallback whenever a user asks a multi-word question around an acronym or rare phrase. On synthetic probes across the `5,374`-chunk corpus, `"What does KPI-7 mean?"` tokenizes to `'-7' & 'kpi'` (`0` hits vs `131` under `OR`), and any multi-word question containing an exact acronym fails whenever one surrounding word is absent from the target chunk.

Language breakdown on `40` tuning questions (Hybrid RRF `Recall@5`):

| Query Mode                      |     `en` (`n = 18`) | `vi` with diacritics (`n = 19`) | `vi` without diacritics (`n = 3`) |
| ------------------------------- | ------------------: | ------------------------------: | --------------------------------: |
| `OR` (baseline, `0006`)         | **83.3%** (`15/18`) |                 68.4% (`13/19`) |                     33.3% (`1/3`) |
| `AND` (filtered, `95%` zero KW) |     77.8% (`14/18`) |                 73.7% (`14/19`) |                     33.3% (`1/3`) |
| `AND`-first then `OR`           | **83.3%** (`15/18`) |                 68.4% (`13/19`) |                     33.3% (`1/3`) |

## 3. Grounded Vietnamese `vi_corpus` Results (`N = 20`, Keyword-Only)

| Query Mode                | Tone Marks |     Zero-Result | `Recall@1` | `Recall@5` | `Recall@20` |     `MRR` | SQL p50 (`ms`) | SQL p95 (`ms`) |
| ------------------------- | ---------- | --------------: | ---------: | ---------: | ----------: | --------: | -------------: | -------------: |
| `OR` (baseline, `0006`)   | With       |     0/20 (0.0%) |      20.0% |      55.0% |       75.0% |     0.374 |          17.57 |          30.88 |
| `OR` (baseline, `0006`)   | Without    |     0/20 (0.0%) |      20.0% |      50.0% |       70.0% |     0.347 |          17.97 |          27.77 |
| `AND` (filtered)          | With       |    8/20 (40.0%) |      60.0% |      60.0% |       60.0% |     0.600 |           7.69 |           8.21 |
| `AND` (filtered)          | Without    |    9/20 (45.0%) |      55.0% |      55.0% |       55.0% |     0.550 |           7.33 |           7.90 |
| `AND` (raw `plainto`)     | With       |   12/20 (60.0%) |      40.0% |      40.0% |       40.0% |     0.400 |           7.42 |           8.47 |
| `AND` (raw `plainto`)     | Without    |   12/20 (60.0%) |      40.0% |      40.0% |       40.0% |     0.400 |           7.55 |           7.97 |
| **`AND`-first then `OR`** | With       | **0/20 (0.0%)** |  **50.0%** |  **75.0%** |   **85.0%** | **0.626** |          18.51 |          29.41 |
| **`AND`-first then `OR`** | Without    | **0/20 (0.0%)** |  **50.0%** |  **75.0%** |   **80.0%** | **0.613** |          18.69 |          29.26 |

Even on grounded in-language Vietnamese queries, pure `AND` fails on `40.0%` (`8/20`) to `45.0%` (`9/20`) of queries (`60.0%` without stop-word filtering). By contrast, `AND`-first with `OR` fallback keeps `0.0%` zero results while lifting `vi_corpus` `Recall@5` by `+20.0` to `+25.0 pp` (`55.0% / 50.0%` to `75.0% / 75.0%`, 95% CI `[53.1%, 88.8%]`).

## 4. Summary

1. Pure `AND` is unusable as the keyword operator (`96.0%` zero results on natural questions, `40%` to `45%` on Vietnamese queries, `5.0%` keyword `Recall@5`), so `OR` must stay as the baseline operator in `0006_search_keyword.sql`.
2. The `7.5 pp` Hybrid `Recall@6` gap between `Vector-only` (`80.0%`) and `OR` (`72.5%`) comes from unweighted `OR` keyword noise on cross-lingual questions and unaccented stop-word collisions (already tracked separately in `#301` and `#302`), not from `OR` itself.
3. Re-evaluating `AND`-first with `OR` fallback alongside keyword ranking normalization (`#302`) and stop-word collision cleanup (`#301`) after duplicate chunks are removed (`#149`) is the right follow-up path.
