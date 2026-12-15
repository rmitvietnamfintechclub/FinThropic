# 0037 Rewrite informal first questions once on miss or refusal

Status: accepted
Date: 2026-12-15   Decided by: Project Leader

## Context

Issue `#416` (`PBI-052`) observed during pilot testing on `fixtures/public/` that informal Vietnamese first questions containing teencode, missing tone marks, and spelling typos frequently returned the fallback reply even when the answer existed in the club documents. The existing follow-up rewriter (`rewriteFollowUp`, ADR 0025) returns early whenever `history` is empty, so first questions receive no rewriting.

Before choosing where to trigger the rewrite, we measured the 10 synthetic informal questions from `#416` (`web/src/server/eval/example/informal-questions.jsonl`) against the 11 public-fixture chunks (`web/src/server/eval/example/public-chunks.jsonl`) using `google:gemini-embedding-001@768` and `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL` unset, `RELEVANCE_THRESHOLD = 0.5`).

On the baseline run without informal rewriting, all 10 informal questions scored `0.616` to `0.742` in top-1 vector cosine similarity (all above `RELEVANCE_THRESHOLD = 0.5`), yet `4/10` (`inf-01`, `inf-04`, `inf-05`, `inf-06`) still returned `not_available` because the generator refused the raw teencode/no-tone-mark phrasing and `4/10` had rank-3/4 retrieval or zero keyword hits.

## Options

- **(a) Rewrite only on threshold miss (`top1VectorSimilarity < RELEVANCE_THRESHOLD`):** catches low-cosine misses before calling `generate`, costing zero extra calls above `0.5`. However, because `gemini-embedding-001@768` scores informal queries in `0.616` to `0.742` on the public fixtures (and `0.59` to `0.75` even on unanswerable queries in `eval/baseline.json`), threshold-only rewriting triggers on `0/10` public informal questions at `RELEVANCE_THRESHOLD = 0.5` and leaves all `4/10` false fallbacks unrecovered.
- **(b) Rewrite once on threshold miss OR on first-pass generate refusal (never more than one rewrite per request):** searches with the raw question first so normal answered questions pay zero extra calls (`0 ms`). When `ctx.rewritten` is unset (never stacking on top of `rewriteFollowUp`), rewrites once with `google:gemini-3.5-flash-lite` (`REWRITE_TIMEOUT_MS = 5,000 ms`, single-line and markup validated, unchanged text skipped) if either the vector threshold misses or the first generation returns the fallback reply, then re-embeds and searches again. Any rewrite error, timeout, or retry failure falls back cleanly without throwing.
- **(c) Always rewrite every first question before searching:** fixes informal phrasing upfront, but adds one LLM call and `~700 ms` latency to every well-formed first question regardless of whether retrieval already succeeds.

## Measurements

### Public informal question set (`11` public-fixture chunks, `10` informal questions)

| Configuration | Recall@1 | Recall@5 | MRR | Correct answers | Correct citations | False fallbacks | Rewrite calls | Avg total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rewrite OFF (baseline) | 60.0% (6/10) | 100.0% (10/10) | 0.725 | 5/9 (55.6%) | 6/10 (60.0%) | 4 | 0/10 | 1,056 |
| Option (a) threshold-only (`0.5`) | 60.0% (6/10) | 100.0% (10/10) | 0.725 | 5/9 (55.6%) | 6/10 (60.0%) | 4 | 0/10 | 1,056 |
| **Option (b) miss or refusal retry** | **80.0% (8/10)** | **100.0% (10/10)** | **0.883** | **6/7 (85.7%)** | **9/10 (90.0%)** | **1** | **5/10** | **2,014** |

Per-question highlights (`eval:compare`, OFF to Option b):

- Retrieval rank improved on `inf-01` (`3 -> 1`), `inf-04` (`3 -> 1`, top-1 cosine `0.646 -> 0.736`), and `inf-05` (`4 -> 2`), with zero retrieval regressions.
- Citations improved by `+30.0 pp` (`6/10 -> 9/10`), recovering `inf-01`, `inf-05`, and `inf-06` from false fallbacks.
- Normal hits (`inf-02`, `inf-03`, `inf-07`, `inf-08`, `inf-10`) incurred `0` rewrite calls (`0 ms` rewrite overhead).
- On `inf-04` (TC1), retrieval reached rank `1` (`five-page-text.pdf` page 2) after rewriting, while the generator remained conservative on the policy edge case (self-paid purchase above `200,000 VND` without prior signature).

### Private tuning and no-answer set (`5,374` chunks, `40` answerable + `10` no-answer)

Measured on `google:gemini-embedding-001@768` + `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL` unset, cached corpus embeddings) and compared against `baseline-0c67938.json`:

| Configuration | Recall@1 | Recall@5 | Recall@6 | MRR | Correct citations | Correct fallbacks | False fallbacks | Rewrite calls | Avg total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline (`0c67938`, OFF) | 20.0% (8/40) | 72.5% (29/40) | 72.5% (29/40) | 0.383 | 29/40 (72.5%) | 8/10 (80.0%) | 2 | 0/50 | 867 |
| **Option (b) ON** | **20.0% (8/40)** | **75.0% (30/40)** | **75.0% (30/40)** | **0.385** | **30/40 (75.0%)** | **8/10 (80.0%)** | **0** | **10/50 (5 changed)** | **1,261** |

- Zero regression on any metric; `Correct citations` and `Recall@5`/`Recall@6` increased `+2.5 pp` (`29/40 -> 30/40`), `MRR` rose `+0.002`, and `falseFallbackCount` dropped from `2` to `0` (`T15` recovered to rank `3` with a valid gold citation).
- `38/40` normally answered tuning questions paid `0` extra rewrite calls and `0 ms` overhead.
- On the `8` true no-answer refusals (`N03` to `N10`), `5/8` returned unchanged wording from the rewriter and skipped re-embedding and re-generation; `Correct fallbacks` remained `8/10` (`80.0%`) with zero new false answers.
- Mean rewrite latency across all `50` questions was `73 ms` (`525` to `814 ms` on the `5` queries that re-searched).

## Decision

Option (b). Keep the 10-step Appendix G pipeline order unchanged, invoke `rewriteInformalQuestion` at most once per request on threshold miss or first-pass generate refusal when `ctx.rewritten` is unset and conversation history is empty, skip re-search when the rewritten text is unchanged, preserve the member's original typed question in `messages`, and fail closed to the fallback reply on any rewrite timeout or error.

## Consequences

- Well-formed questions that answer on the first pass incur zero additional latency or tokens.
- Informal first questions with teencode, missing tone marks, or typos recover substantial retrieval and citation accuracy (`+20.0 pp` Recall@1, `+30.0 pp` citations on the public informal set) without adding a hand-maintained teencode dictionary.
- True unanswerable questions pay at most one short rewrite call (and skip re-search when wording is already standard), adding `~500` to `800 ms` on refusals only.
- Once `#147` loads conversation history for follow-ups, non-empty history is owned solely by `rewriteFollowUp` (even when it times out or falls back), guaranteeing at most one rewrite call per request.
