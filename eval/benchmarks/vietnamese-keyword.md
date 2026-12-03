# Vietnamese Keyword Search Benchmark (`#150`, `PBI-020.6`)

Date: 2026-12-03
Baseline commit: `0c67938`
Corpus: `5,374` chunks across `418` EBMB documents (`300` tokens, `20%` overlap, pipeline `v3`)
Engine: `PGlite 0.6.1` (`PostgreSQL 19.0` WASM) with `unaccent` and `pg_trgm` extensions

## 1. Corpus and Query Design

Inspection of the `5,374`-chunk evaluation corpus shows two important structural facts:

1. **Bilingual corpus with NFD-encoded Vietnamese files:** `1,262 / 5,374` chunks (`23.5%`) across `211` documents contain Vietnamese diacritics, and `227 / 1,262` Vietnamese chunks (`18.0%`) use decomposed NFD combining marks (for example retail invoices, forms, and interview templates).
2. **Cross-lingual tuning labels:** All `22` Vietnamese questions in the `40`-question tuning set target English-language club rulebooks (only `1` gold page contains a short Vietnamese address and tax snippet). Evaluating only the tuning set therefore measures cross-lingual lexical overlap rather than Vietnamese-to-Vietnamese retrieval.

To measure both real tuning impact and in-language Vietnamese matching without bias, we evaluated two paired datasets stored exclusively in private git-ignored fixtures:

- **Dataset A (`tuning_vi`, `N = 22` all Vietnamese tuning questions; `N = 14` keyword-anchored subset):** `19` questions originated with tone marks and `3` originated without diacritics. For all `22`, we constructed exact paired versions `(a)` with tone marks and `(b)` without tone marks (`đ` and `Đ` folded to `d` and `D`, combining marks stripped). The `14`-question keyword-anchored subset selects tuning questions containing explicit entity names, English domain terms, or Vietnamese terms present on the target page.
- **Dataset B (`vi_corpus`, `N = 20` grounded in-language Vietnamese queries):** `12` natural full-sentence Vietnamese questions and `8` short Vietnamese keyword queries (`2` to `7` terms) targeting distinct pages, sections, or spreadsheet row ranges inside Vietnamese-language corpus documents (`16` NFC-encoded targets, `4` NFD-encoded targets), each tested in paired `(a)` with tone marks and `(b)` without tone marks forms.

We also verified controlled Vietnamese matching (`"kinh phi"` vs `"kinh phí"` across all `5,374` chunks, full `67`-character Vietnamese alphabet folding in both NFC and NFD, and `5` synthetic `1`-character typo probes) and checked full `40`-question Hybrid RRF end-to-end impact (`google:gemini-embedding-001@768`, `k = 60`, top-`6` context).

## 2. Extension and Unicode Verification

- **`extensions.unaccent` folding check:** Passing all `67` Vietnamese letters (`a..đ`, uppercase and lowercase, with all five tone marks plus `ă`, `â`, `ê`, `ô`, `ơ`, `ư`) through `public.immutable_unaccent` returned exact 1-to-1 ASCII equivalents for both NFC and NFD inputs (`NFC exact match: true`, `NFD exact match: true`).
- **NFD tokenization behavior:** In `to_tsvector('simple', text)` without `unaccent`, NFC and NFD spellings of the same Vietnamese word produce distinct lexemes and fail exact matching even when the user types with tone marks. Normalizing through `immutable_unaccent` collapses NFC and NFD inputs into identical ASCII tokens.
- **Controlled `"kinh phi"` vs `"kinh phí"` check across `5,374` chunks:**
  - `simple` FTS without `unaccent`: `"kinh phí"` matches `116` NFC chunks; `"kinh phi"` matches `0` chunks.
  - `simple` + `fts_unaccent` (`0006_search_keyword.sql`): `"kinh phí"` matches `145` chunks and `"kinh phi"` matches the exact same `145` chunks (NFC, NFD, and unaccented occurrences).
- **PostgreSQL / Supabase support (`pg_trgm` vs `PGroonga`):**
  - `pg_trgm` is a core PostgreSQL contrib extension supported on both Supabase (`PostgreSQL 17` in `supabase/config.toml`) and `@electric-sql/pglite` (`0.6.1`).
  - `PGroonga` is supported as an extension on Supabase (`PostgreSQL 15` and `17`), **but** its default normalizers (`NormalizerAuto`, `NormalizerNFKC150`) perform NFKC folding without stripping Vietnamese diacritics (requiring `unaccent` pre-processing anyway), and `PGroonga` is **not** included in `@electric-sql/pglite` `0.6.1`. Adopting `PGroonga` would break the offline deterministic `PGlite` evaluation runner (`web/src/server/eval/sqlSearch.ts`).
- **Local Supabase CLI check:** `supabase --version` (`3.4.0`) ran, while `docker` is absent in this environment; running `supabase test db` fails with `DbConnectError` (`dial error (connect ECONNREFUSED 127.0.0.1:54322)`).

## 3. Storage and Index Size Overhead (`5,374` Chunks)

Measured in isolated `PGlite` tables after `VACUUM FULL` and `VACUUM ANALYZE` (`pg_relation_size` / `pg_total_relation_size`, which includes heap, TOAST, and indexes):

| Configuration                                      | Heap (`MiB`) |  Key GIN Index (`MiB`) | Total Table + Indexes (`MiB`) | Delta vs Minimal (`MiB`) | Delta vs Prod Baseline (`MiB`) |
| -------------------------------------------------- | -----------: | ---------------------: | ----------------------------: | -----------------------: | -----------------------------: |
| Minimal `chunks` (PK only, no FTS)                 |         4.74 |                    n/a |                          5.10 |                     0.00 |                         -13.41 |
| `simple` FTS only (`fts_simple` + GIN)             |         6.78 |                   2.22 |                         12.68 |                    +7.58 |                          -5.84 |
| `english` FTS only (`fts` + GIN)                   |         7.08 |                   1.80 |                         11.20 |                    +6.10 |                          -7.31 |
| **Prod baseline (`fts` + `fts_unaccent`, `0002`)** |         7.27 |            1.81 + 2.12 |                     **18.52** |                   +13.41 |                       **0.00** |
| Baseline + `pg_trgm` (`text_unaccent` + GIN)       |         8.08 | +4.75 (`gin_trgm_ops`) |                         26.36 |                   +21.26 |             **+7.84 (+42.4%)** |

Before `VACUUM FULL` compaction (incremental inserts with GIN pending lists), the `pg_trgm` GIN index measured `8.72 MiB` (`9,142,272` bytes) vs `5.45 MiB` (`5,709,824` bytes) for `fts_unaccent`, alongside `2.71 MiB` (`2,845,278` bytes) of stored `text_unaccent` column payload.

## 4. Benchmark Results

### Dataset A: Official Vietnamese Tuning Questions (`tuning_vi`, `N = 22`)

| Configuration                            | Tone Marks |     Zero-Result | Recall@5 | Recall@20 |     MRR@5 |    MRR@20 | p50 (`ms`) | p95 (`ms`) |
| ---------------------------------------- | ---------- | --------------: | -------: | --------: | --------: | --------: | ---------: | ---------: |
| `english` FTS only (`chunks.fts`)        | With       |     0/22 (0.0%) |     0.0% |      9.1% |     0.000 |     0.009 |       15.1 |       27.8 |
| `english` FTS only (`chunks.fts`)        | Without    |     0/22 (0.0%) |     9.1% |     13.6% |     0.068 |     0.073 |       15.5 |       27.5 |
| `simple` FTS only (no `unaccent`)        | With       |     0/22 (0.0%) |     0.0% |      9.1% |     0.000 |     0.007 |       17.5 |       30.0 |
| `simple` FTS only (no `unaccent`)        | Without    |     0/22 (0.0%) |     4.5% |     13.6% |     0.045 |     0.054 |       17.9 |       29.7 |
| **Baseline (`simple` + `fts_unaccent`)** | With       | **0/22 (0.0%)** | **0.0%** |  **9.1%** | **0.000** | **0.009** |   **23.7** |   **35.3** |
| **Baseline (`simple` + `fts_unaccent`)** | Without    | **0/22 (0.0%)** | **0.0%** |  **0.0%** | **0.000** | **0.000** |   **22.1** |   **32.6** |
| `pg_trgm` `%` (`threshold = 0.3`)        | With       |   17/22 (77.3%) |     0.0% |      0.0% |     0.000 |     0.000 |      223.0 |      235.0 |
| `pg_trgm` `%` (`threshold = 0.3`)        | Without    |   17/22 (77.3%) |     0.0% |      0.0% |     0.000 |     0.000 |      222.5 |      239.3 |
| `pg_trgm` `<%` (`threshold = 0.6`)       | With       |  22/22 (100.0%) |     0.0% |      0.0% |     0.000 |     0.000 |      141.6 |      187.6 |
| `pg_trgm` `<%` (`threshold = 0.6`)       | Without    |  22/22 (100.0%) |     0.0% |      0.0% |     0.000 |     0.000 |      144.3 |      187.4 |
| `pg_trgm` `<%` (`threshold = 0.35`)      | With       |     0/22 (0.0%) |     0.0% |      0.0% |     0.000 |     0.000 |      399.3 |      517.1 |
| `pg_trgm` `<%` (`threshold = 0.35`)      | Without    |     0/22 (0.0%) |     0.0% |      0.0% |     0.000 |     0.000 |      403.0 |      518.0 |

On the `N = 14` keyword-anchored tuning subset, every method had `0.0%` `Recall@5` with tone marks; without tone marks, only `english` FTS (`14.3%` `Recall@5`, `21.4%` `Recall@20`, `MRR@5 = 0.107`) and `simple` FTS (`7.1%` `Recall@5`, `21.4%` `Recall@20`, `MRR@5 = 0.071`) hit English terms by accident because unaccented Vietnamese words failed to match the Vietnamese statutory documents that outranked English gold chunks under `fts_unaccent`. All `pg_trgm` variants scored `0.0%` `Recall@5` and `0.0%` `Recall@20` on the `14`-question subset as well.

Why Dataset A keyword-only `Recall@5` is near zero across all SQL configurations:

- `keyword_tsquery` joins `10` to `18` unigrams with `OR`, matching `963` to `3,690` chunks per question across the corpus. Vietnamese statutory and proposal documents match multiple Vietnamese words at higher raw `ts_rank_cd` cover density than the English gold rulebook pages.
- Unaccented collisions in `search_stop_words()` also distort `ts_rank_cd`: accented Vietnamese words not in the stop list (such as `"thể"` -> `"the"` and `"ít"` -> `"it"`) are unaccented _after_ stop-word removal, injecting English function words into the `OR` query (`3,426` matched chunks for one tuning question).

### Dataset B: Grounded Vietnamese-Document Queries (`vi_corpus`, `N = 20`)

| Configuration                            | Tone Marks |     Zero-Result |  Recall@1 |  Recall@5 | Recall@20 |     MRR@5 |    MRR@20 | p50 (`ms`) | p95 (`ms`) |
| ---------------------------------------- | ---------- | --------------: | --------: | --------: | --------: | --------: | --------: | ---------: | ---------: |
| `english` FTS only (`chunks.fts`)        | With       |     0/20 (0.0%) |     35.0% |     80.0% |     90.0% |     0.512 |     0.521 |       13.4 |       18.1 |
| `english` FTS only (`chunks.fts`)        | Without    |     0/20 (0.0%) |      5.0% |     10.0% |     25.0% |     0.067 |     0.078 |       13.4 |       23.9 |
| `simple` FTS only (no `unaccent`)        | With       |     0/20 (0.0%) |     35.0% |     80.0% |     90.0% |     0.512 |     0.521 |       15.5 |       22.2 |
| `simple` FTS only (no `unaccent`)        | Without    |     0/20 (0.0%) |      5.0% |     10.0% |     25.0% |     0.067 |     0.078 |       16.8 |       27.8 |
| **Baseline (`simple` + `fts_unaccent`)** | With       | **0/20 (0.0%)** | **25.0%** | **55.0%** | **75.0%** | **0.383** | **0.397** |   **19.5** |   **35.6** |
| **Baseline (`simple` + `fts_unaccent`)** | Without    | **0/20 (0.0%)** | **20.0%** | **50.0%** | **75.0%** | **0.329** | **0.347** |   **19.6** |   **32.5** |
| `pg_trgm` `%` (`threshold = 0.3`)        | With       |   10/20 (50.0%) |     20.0% |     35.0% |     35.0% |     0.252 |     0.252 |      227.7 |      244.7 |
| `pg_trgm` `%` (`threshold = 0.3`)        | Without    |   10/20 (50.0%) |     20.0% |     35.0% |     35.0% |     0.252 |     0.252 |      227.4 |      244.2 |
| `pg_trgm` `<%` (`threshold = 0.6`)       | With       |   10/20 (50.0%) |     45.0% |     45.0% |     50.0% |     0.450 |     0.454 |      146.2 |      177.7 |
| `pg_trgm` `<%` (`threshold = 0.6`)       | Without    |   10/20 (50.0%) |     45.0% |     45.0% |     50.0% |     0.450 |     0.454 |      146.0 |      178.5 |
| `pg_trgm` `<%` (`threshold = 0.35`)      | With       |     0/20 (0.0%) |     85.0% |     85.0% |     90.0% |     0.850 |     0.854 |      388.9 |      481.3 |
| `pg_trgm` `<%` (`threshold = 0.35`)      | Without    |     0/20 (0.0%) |     85.0% |     85.0% |     90.0% |     0.850 |     0.854 |      390.3 |      486.3 |
| `fts_unaccent` + `ts_rank_cd(..., 33)`   | With       |     0/20 (0.0%) |     35.0% |     70.0% |     90.0% |     0.500 |     0.522 |       19.3 |       36.2 |
| `fts_unaccent` + `ts_rank_cd(..., 33)`   | Without    |     0/20 (0.0%) |     40.0% |     65.0% |     90.0% |     0.492 |     0.520 |       20.4 |       32.5 |
| `fts_unaccent` + `ts_rank(..., 32)`      | With       |     0/20 (0.0%) |     75.0% |     95.0% |    100.0% |     0.838 |     0.842 |       14.0 |       18.8 |
| `fts_unaccent` + `ts_rank(..., 32)`      | Without    |     0/20 (0.0%) |     75.0% |     95.0% |    100.0% |     0.829 |     0.834 |       14.2 |       18.3 |

Sub-slice and query-plan observations on Dataset B:

- **Without `unaccent`, unaccented Vietnamese search collapses:** `Recall@5` drops from `80.0%` to `10.0%` (`-70.0 pp`), and on the `8` short keyword-only queries drops from `75.0%` to `0.0%`. On the `4` NFD-encoded targets, `simple` FTS without `unaccent` manages only `25.0%` `Recall@5` with tone marks and `0.0%` without tone marks, whereas `fts_unaccent` with `ts_rank(..., 32)` achieves `75.0%` `Recall@5` (`100.0%` `Recall@20`) for both.
- **Why `pg_trgm` is rejected:** Whole-chunk `similarity` (`%` at `0.3`) and default `word_similarity` (`<%` at `0.6`) leave `10/20` (`50.0%`) queries with zero results because long Vietnamese questions and `750`-character chunks share low trigram Jaccard overlap. Lowering the threshold (`<%` at `0.35`) raises `Recall@5` to `85.0%` but hurts NFD table/invoice targets (`25.0%` `Recall@5` on `nfd4`), runs `20x` to `28x` slower (`388.9 to 390.3 ms` p50 vs `14.0 to 19.6 ms` for FTS; `EXPLAIN ANALYZE` shows `2,199` GIN trigram candidates rechecked in `259.0 ms` vs `0.905 to 1.728 ms` for FTS), and requires `+7.84 MiB` (`+42.4%`) extra storage. Per-token `pg_trgm` across query words took `450.0 to 3,012.9 ms` per query (`4` timed samples). On `5` synthetic `1`-character typo probes, `pg_trgm` (`<%` at `0.35`) hit `3/5` vs `1/5` for baseline FTS; vector embeddings already cover minor typos in Hybrid RRF.

## 5. End-to-End Hybrid RRF Verification (`40` Tuning Questions)

Because `ts_rank(..., 32)` improved Dataset B (`55.0%/50.0% -> 95.0%/95.0%` `Recall@5`) and `40`-question keyword-only `Recall@5` (`17.5% -> 30.0%`) at lower latency (`14.0 ms` vs `19.5 ms`), we tested whether changing the ranking function in `0006_search_keyword.sql` helps or harms end-to-end Hybrid RRF (`VECTOR_SEARCH_LIMIT = 20`, `KEYWORD_SEARCH_LIMIT = 20`, `RRF_K = 60`, top-`6` merge):

| Keyword Ranker (`fts_unaccent`)                 |  KW40 R@5 | KW40 R@20 | Hybrid RRF R@1 |  Hybrid RRF R@5 | Hybrid RRF R@6 | Hybrid MRR@6 |
| ----------------------------------------------- | --------: | --------: | -------------: | --------------: | -------------: | -----------: |
| **Baseline (`ts_rank_cd(..., 0)`)**             |     17.5% |     30.0% |          20.0% |       **72.5%** |      **72.5%** |        0.383 |
| `ts_rank_cd(..., 33)` (length-normalized)       |     20.0% |     30.0% |      **22.5%** |       **72.5%** |      **72.5%** |    **0.388** |
| `ts_rank(..., 32)`                              | **30.0%** | **40.0%** |          20.0% | 67.5% (-5.0 pp) |          72.5% |        0.374 |
| `ts_rank(..., 32)` + expanded stop words (`v2`) | **30.0%** | **42.5%** |          20.0% | 70.0% (-2.5 pp) |      **75.0%** |        0.383 |

Changing `ts_rank_cd` to `ts_rank(..., 32)` immediately regresses Hybrid RRF `Recall@5` by `-5.0 pp` (`72.5% -> 67.5%`) on the official tuning set, while `ts_rank_cd(..., 33)` changes only `1` rank-`1` question (`20.0% -> 22.5%`, within the `[10%, 35%]` 95% Wilson CI) and leaves `Recall@5` and `Recall@6` unchanged (`72.5%`). With local Docker unavailable to verify a migration via `supabase test db`, keeping the baseline schema unchanged in `#150` is the safest evidence-backed choice.
