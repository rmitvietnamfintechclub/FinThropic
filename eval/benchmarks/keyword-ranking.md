# Keyword ranking, bilingual retrieval and reranking

21 December 2026 · [Issue #302](https://github.com/rmitvietnamfintechclub/FinThropic/issues/302) · chat revision `d915718`

**Keep the hybrid SQL ranking.** Every alternative lost at least one tuning hit after fusion. Separately, use bilingual retrieval with the existing reranker by default in chat. We prioritized finding a reference in the six passages available to generation. Bilingual retrieval improved that count from 49 to 52 out of 60, at the cost of three fewer first-place hits and about 0.2 s more median completion time on standalone questions.

## What the sample can tell us

We reconstructed references for 40 tuning questions and 20 additional questions visible in the review sheet (H). We matched clauses to PDF pages and sections, and manually identified passage blocks for forms. One malformed tuning ID was inferred from position. We excluded unnumbered additions and ten no-answer cases. The 39 marked “keep” form a subset of these 60.

**H is a review sample.** Its independence and the official labels are unverified. These results measure retrieval against reconstructed references. They cannot establish answer accuracy, refusal quality or final hold-out performance. Keep #302 open for the Project Leader to verify independence under [#96](https://github.com/rmitvietnamfintechclub/FinThropic/issues/96) and arrange a fresh set if there is overlap.

We rebuilt 418 EBMB-visible documents into 5,374 chunks before deduplication (ingest `8984442`, 300 tokens, 20% overlap). A temporary local adapter used PGlite with canonical copies per #149, actual titles, the BM25 migration and exact cosine search with 768-dimensional Gemini Embedding 001 vectors. We reused 5,373 cached document vectors. The standard [offline runner](../../web/src/server/eval/run.ts) uses hybrid retrieval and does not switch paths with the chat flag.

## 1. Which SQL ranking should hybrid search use?

Each cell gives **hits@5 / MRR**. A hit means at least one matching passage within the cutoff. MRR averages the reciprocal rank of the first match, counting misses as zero. The cutoff for MRR is 20 for keyword search and six for hybrid. Compare within a column. Hybrid combined 30 vector and 20 keyword results using reciprocal rank fusion (RRF, k = 60) before any reranking.

| SQL ranking | Keyword, tuning (40) | Hybrid, tuning (40) | Keyword, H (20) | Hybrid, H (20) |
| --- | ---: | ---: | ---: | ---: |
| `ts_rank_cd(0)` | 8 / 0.152 | 29 / 0.384 | 2 / 0.067 | 10 / 0.408 |
| `ts_rank_cd(1)` | 8 / 0.133 | 27 / 0.363 | 2 / 0.045 | 10 / 0.417 |
| `ts_rank_cd(5)` | 10 / 0.198 | 28 / 0.425 | 1 / 0.064 | 11 / 0.404 |
| `ts_rank(0)` | 12 / 0.191 | 25 / 0.360 | 4 / 0.140 | 11 / 0.458 |
| `ts_rank(1)` | 12 / 0.152 | 24 / 0.350 | 4 / 0.102 | 10 / 0.392 |

Issue #302 requires no drop in hybrid recall@5 or MRR and a gain of more than one question. The best keyword-only count rose from 8 to 12, but those rankings retrieved only 25 and 24 hybrid hits versus 29. The same decision held with the earlier 20-vector limit on `8984442`. Keep [ADR 0024](../../docs/adr/0024-vietnamese-keyword-search.md) and the existing SQL. Flag 32 preserves rank order, so 32 and 33 are represented by 0 and 1 respectively.

## 2. Which passages reach chat?

[Bilingual search](../../docs/adr/0040-bilingual-retrieval.md) used the local glossary and weighted RRF (k = 20), with up to 30 results per vector search and 20 per BM25 list. No standalone question triggered expansion. For both reranked runs we kept up to 15 fused candidates, filled by cosine then remaining fused rank to 30, and asked Gemini 3.5 Flash-Lite to select six. The table includes fallback to the fused order on rerank failure.

| Method | Hits@1 | Hits@5 | Hits@6 | MRR@6 | Tuning hits@6 | H hits@6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hybrid | 16 | 39 | 40 (66.7%) | 0.392 | 29/40 | 11/20 |
| Bilingual | 15 | 40 | 43 (71.7%) | 0.419 | 30/40 | 13/20 |
| Hybrid + rerank | 21 | 48 | 49 (81.7%) | 0.531 | 36/40 | 13/20 |
| Bilingual + rerank | 18 | 49 | 52 (86.7%) | 0.521 | 38/40 | 14/20 |

Most of the gain came from reranking. Between reranked paths, bilingual gained three top-six hits and lost none (two-sided exact paired p = 0.25). Both had 35/40 tuning hits at five. On the 39 “keep” questions, top-six hits were 29 for hybrid and 31 for bilingual.

Hybrid fell back four times and bilingual once. On the 56 questions where both rerankers succeeded, hybrid led 47 to 46 at five and bilingual led 49 to 48 at six. The margin is small. The [earlier 88.1% result](bilingual-retrieval.md) used 336 prompts and OPUS-MT. The [rerank benchmark](rerank.md) used a different set and also scored citations. Percentages across these runs are not directly comparable.

## 3. How long did a streamed response take?

Two workers alternated the reranked paths on the same shuffled questions and eight scripted follow-ups per path. We timed loopback HTTP through the chat controller and NDJSON stream, including live Gemini calls for query embeddings, any rewrites, reranking and generation, plus citation checks. Authentication simulated an EBMB session, conversations were in memory and search ran locally. Hosted Supabase, remote network access to the app and browser rendering are outside these measurements.

| Sample per path | Retrieval with rerank | Median first visible (ms) | Median complete (ms) | p95 complete (ms) | Refusals |
| --- | --- | ---: | ---: | ---: | ---: |
| 60 standalone | Hybrid | 1,752.5 | 2,136 | 3,086 | 1 |
| 60 standalone | Bilingual | 1,930.5 | 2,344.5 | 3,211 | 1 |
| 8 follow-ups | Hybrid | 2,171 | 2,464.5 | 3,032 | 0 |
| 8 follow-ups | Bilingual | 2,919 | 3,041.5 | 3,474 | 1 |

All 136 requests succeeded over HTTP, with 133 streamed answers and three refusals. Timings include refusals. Both paths rewrote all eight follow-ups. Hybrid also retried two standalone questions. The nearest-rank p95 for eight requests is the maximum.

Subtracting hybrid completion time from bilingual **for each pair** gave a median increase of 187.5 ms for standalone questions (24 ms for 27 English and 291 ms for 33 Vietnamese questions). All eight follow-ups were slower, with a median paired increase of 823 ms. Paired differences and differences of medians need not agree.

Before rollout, verify the existing BM25 migration and role isolation, then check citations, refusals, latency and spend on the target environment. Set `CHAT_BILINGUAL_SEARCH=false` and redeploy to restore hybrid retrieval with reranking.
