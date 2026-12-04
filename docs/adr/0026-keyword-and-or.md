# 0026 Keep OR between keyword terms in search_chunks_keyword

Status: proposed
Date: 2026-12-04 Decided by: AI/RAG 3 (Minh Long)

## Context

`supabase/migrations/0006_search_keyword.sql` builds keyword queries in `keyword_tsquery(question)` by removing stop words (`search_stop_words()`), stripping accents (`immutable_unaccent`), and joining the remaining lexemes with `OR` (`tsquery_or_agg`). Issue `#121` (`PBI-020.2`) compares `OR` against `AND` on zero-result rate, `Recall@5`, and end-to-end Hybrid RRF (`k = 60`, `20/20` candidates merged to `6`) across the `5,374`-chunk EBMB corpus (`300` tokens, `20%` overlap, pipeline `v3`) in `PostgreSQL 17.11` (`en_US.UTF-8` locale, matching Supabase Postgres and `PGlite` `C.UTF-8`). Full tables are recorded in [eval/benchmarks/keyword-and-or.md](../../eval/benchmarks/keyword-and-or.md).

## Options

1. **Keep `OR` (`tsquery_or_agg` in `0006_search_keyword.sql`) (chosen):**
   - **Behavior:** `0/50` (`0.0%`) zero-result rate on the `50` official questions (`40` tuning + `10` no-answer) and `0/20` (`0.0%`) on grounded Vietnamese `vi_corpus` queries (with and without tone marks), `17.5%` keyword-only `Recall@5` on tuning (`55.0%` / `50.0%` on `vi_corpus`), `72.5%` Hybrid RRF `Recall@5` (`MRR = 0.383`, matching `eval/baseline.json`), and `18.89 ms` p50 SQL latency. Preserves exact acronym fallback (`"What does KPI-7 mean?"` hits `131` chunks under `OR` versus `0` under `AND`).
   - **Trade-off:** natural `3` to `18`-word questions (`median = 10` terms) match broad `OR` candidates that dilute RRF `Recall@6` from `80.0%` (`Vector-only`) to `72.5%`, especially on cross-lingual Vietnamese questions.
2. **Switch to pure `AND` (`tsquery_and_agg` or `plainto_tsquery`):**
   - **Failure mode:** returns `48/50` (`96.0%`) zero results on the official `50` questions (`38/40 = 95.0%` answerable, `10/10 = 100.0%` no-answer; `50/50 = 100.0%` without stop-word filtering) and `8/20` (`40.0%`) to `9/20` (`45.0%`) zero results on `vi_corpus`, dropping tuning keyword `Recall@5` from `17.5%` to `5.0%` (`0.0%` for `plainto_tsquery`). Returning zero keyword hits collapses Hybrid RRF to `Vector-only` (`80.0%` `Recall@6`) while breaking acronym and partial-overlap keyword retrieval (`0` hits on `"What does KPI-7 mean?"`).
3. **`AND`-first with `OR` fallback (`and_then_or`):**
   - **Behavior:** keeps `0.0%` zero-result rate and improves `vi_corpus` `Recall@5` from `55.0% / 50.0%` to `75.0% / 75.0%` (`MRR` `0.374 / 0.347` to `0.626 / 0.613`) at `20.46 ms` p50, while leaving `40`-question tuning Hybrid RRF at `72.5%` `Recall@5` (`0.379` `MRR`) because `38/40` questions still fall back to `OR`.

## Decision

Keep Option 1 (`OR` via `tsquery_or_agg` in `0006_search_keyword.sql`) and add no migration in `#121`. Do not adopt pure `AND` because its `96.0%` zero-result rate disables the keyword branch on real user questions.

## Consequences

- **Exact-term resilience preserved:** Acronym, code, and partial-match queries continue to surface keyword candidates with `0.0%` zero-result rate.
- **No schema or test churn:** Existing `0006_search_keyword.sql` and `04_search_keyword.test.sql` stay unchanged.
- **Follow-up path:** Re-evaluate `AND`-first with `OR` fallback alongside keyword ranking normalization (`#302`) and stop-word collision cleanup (`#301`) once duplicate chunks are removed (`#149`), since unweighted `OR` noise currently costs `7.5 pp` at `Recall@6` (`72.5%` vs `80.0%` `Vector-only`).
