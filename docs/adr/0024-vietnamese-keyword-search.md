# 0024 Keep simple FTS with immutable_unaccent for Vietnamese keyword search

Status: proposed
Date: 2026-12-03 Decided by: AI/RAG 3 (Minh Long)

## Context

`supabase/migrations/0002_core_tables.sql` and `0006_search_keyword.sql` implement keyword search over `chunks.fts_unaccent` (`to_tsvector('simple', public.immutable_unaccent(text))`) with stop-word removal before diacritic stripping (`search_stop_words()` + `keyword_tsquery()`), `OR`-joined lexemes, and `ts_rank_cd(c.fts_unaccent, keywords)`. Issue `#150` (`PBI-020.6`) evaluates whether this baseline handles Vietnamese queries with and without tone marks cleanly across the `5,374`-chunk EBMB corpus (`300` tokens, `20%` overlap, pipeline `v3`), or whether `pg_trgm`, `PGroonga`, or another SQL change is justified.

Full benchmark tables and query-plan details are recorded in [eval/benchmarks/vietnamese-keyword.md](../../eval/benchmarks/vietnamese-keyword.md).

## Options

We evaluated the keyword search configurations in `PGlite 0.6.1` (`PostgreSQL 19.0` WASM) across two paired datasets (`with tone marks` vs `without tone marks`): the `22` Vietnamese questions from the `40`-question tuning set (plus their `14` keyword-anchored subset) and `20` grounded in-language Vietnamese queries targeting the `1,262` Vietnamese chunks in the `5,374`-chunk corpus (`18.0%` of which contain decomposed NFD combining marks):

1. **`simple` (or `english`) FTS only, without `fts_unaccent`:**
   - **Cost / benefit:** saves `2.12 MiB` GIN index (`7.31 MiB` total relation delta vs `fts` only), `13.4 to 16.8 ms` p50 query latency.
   - **Failure mode:** on grounded Vietnamese queries (`N = 20`), `Recall@5` collapses from `80.0%` (with tone marks) to `10.0%` (without tone marks), and on short keyword queries drops from `75.0%` to `0.0%`. On `"kinh phi"` vs `"kinh phí"` across `5,374` chunks, `"kinh phi"` returns `0` matches (`"kinh phí"` returns `116`). On NFD-encoded chunks (`N = 4`), `Recall@5` is only `25.0%` even with tone marks (`0.0%` without) because NFD combining sequences fail exact NFC token equality.
2. **Current baseline (`simple` + `immutable_unaccent` in `0006_search_keyword.sql`) (chosen):**
   - **Behavior:** `immutable_unaccent` maps all `67` Vietnamese letters (NFC and NFD, including `đ` and `Đ`) to ASCII identically. `"kinh phi"` and `"kinh phí"` both match the exact same `145` chunks across `5,374` chunks, zero-result rate is `0/22` (`0.0%`) on tuning questions and `0/20` (`0.0%`) on in-corpus Vietnamese queries, and p50 latency is `19.5 to 23.7 ms` (`1.728 ms` SQL execution in `EXPLAIN ANALYZE`).
   - **In-corpus recall:** `55.0%` (with tone marks) and `50.0%` (without tone marks) `Recall@5`, `75.0%` `Recall@20` on both, preserving end-to-end Hybrid RRF `Recall@5 = 72.5%` and `MRR = 0.383` on the `40`-question tuning set ([eval/benchmarks/vietnamese-keyword.md](../../eval/benchmarks/vietnamese-keyword.md), section 5).
3. **Trigram similarity (`pg_trgm` on `text_unaccent` with `gin_trgm_ops`):**
   - **Cost:** adds a stored `text_unaccent` column (`2.71 MiB` raw payload) and a `gin_trgm_ops` index (`4.75 MiB` compacted, `8.72 MiB` pre-compaction), increasing total table + index storage by `+7.84 MiB` (`+42.4%`, from `18.52 MiB` to `26.36 MiB`).
   - **Performance:** default `%` (`0.3`) and `<%` (`0.6`) produce `50.0%` (`10/20`) zero results on in-corpus Vietnamese queries (`35.0%` to `45.0%` `Recall@5`, `146 to 228 ms` p50) and `77.3%` to `100.0%` zero results on tuning questions. Lowering `<%` to `0.35` reaches `85.0%` `Recall@5` on `vi_corpus` (`25.0%` on NFD table/invoice targets) at `388.9 to 390.3 ms` p50 (`20x` slower than baseline FTS; `259.0 ms` in `EXPLAIN ANALYZE` rechecking `2,199` rows), while per-token trigram takes `450 to 3,013 ms` per query. On `5` typo probes, `<%` (`0.35`) recovers `3/5` vs `1/5` for baseline FTS, which does not justify `+42.4%` storage and `20x` latency when vector embeddings already handle minor spelling drift in Hybrid RRF.
4. **`PGroonga` multilingual FTS extension:**
   - Verified available on Supabase `PostgreSQL 15` and `17`, **but** default normalizers (`NormalizerAuto`, `NormalizerNFKC150`) do not strip Vietnamese tone marks without `unaccent`, and `@electric-sql/pglite` (`0.6.1`) does not ship `pgroonga`, which would break the offline `PGlite` evaluation runner (`web/src/server/eval/sqlSearch.ts`).
5. **Immediate migration switching `ts_rank_cd(..., 0)` to `ts_rank(..., 32)` (or `ts_rank_cd(..., 33)`):**
   - `ts_rank(c.fts_unaccent, keywords, 32)` boosts in-corpus Vietnamese `Recall@5` to `95.0% / 95.0%` (`14.0 / 14.2 ms` p50) and `40`-question keyword-only `Recall@5` from `17.5%` to `30.0%`, **but regresses Hybrid RRF `Recall@5` on the official `40`-question tuning set from `72.5%` to `67.5%` (`-5.0 pp`)**. Length-normalized `ts_rank_cd(..., 33)` raises `vi_corpus` `Recall@5` (`70.0% / 65.0%`) and Hybrid `R@1` (`20.0% -> 22.5%`) while keeping `Recall@5` at `72.5%`, within single-question sampling noise (`95%` Wilson CI `[10%, 35%]`).

## Decision

Keep Option 2: retain the existing `simple` + `fts_unaccent` schema and `search_chunks_keyword` implementation in `supabase/migrations/0002_core_tables.sql` and `0006_search_keyword.sql`, and add no migration, `pg_trgm` index, or `PGroonga` dependency in `#150`.

## Consequences

- **Schema and runtime stability:** Zero new migrations, zero added storage (`0` bytes over existing `18.52 MiB`), `0.0%` zero-result rate on both accented and unaccented Vietnamese queries, full NFC/NFD normalization across `227` decomposed corpus chunks, and full parity between Supabase (`PostgreSQL 17`) and the offline `PGlite` evaluation harness.
- **Cross-lingual limitation remains expected for keyword-only search:** On the `22` Vietnamese tuning questions whose gold passages are English rulebook PDFs, keyword-only `Recall@5` is `0.0%`; cross-lingual Vietnamese-to-English retrieval relies on `gemini-embedding-001` vector search inside Hybrid RRF (`72.5%` `Recall@5`).
- **Two concrete SQL follow-ups identified (separate PBI-020 / post-deduplication work):**
  1. Re-evaluate `ts_rank_cd(c.fts_unaccent, keywords, 33)` and `ts_rank(c.fts_unaccent, keywords, 32)` after deduplicating redundant `.docx` rulebook copies (ADR `0019`), since `ts_rank(..., 32)` gains `+40.0` to `+45.0 pp` `Recall@5` on Vietnamese-to-Vietnamese retrieval (`95.0%` vs `55.0% / 50.0%`).
  2. Expand `search_stop_words()` in a dedicated migration to cover high-frequency accented Vietnamese words whose unaccented forms collide with English stop words (notably `"thể"` -> `"the"`, `"ít"` -> `"it"`, and `"ở"` -> `"o"`), and re-verify on the `20` hold-out questions before pilot.

## Follow-up on 21 December 2026

The [post-deduplication comparison for #302](../../eval/benchmarks/keyword-ranking.md) keeps `ts_rank_cd(..., 0)` for hybrid search. It found a top-five match for 29/40 tuning questions. Each of the four alternatives lost one to five hits after fusion, so none met the hybrid recall and MRR criteria. No SQL migration is needed. The additional 20 review questions do not establish an independent hold-out result. [Bilingual chat](0040-bilingual-retrieval.md) uses a separate BM25 function.
