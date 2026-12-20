# Rerank step benchmark (#466, PBI-032.1)

**Result, 20 December 2026.** Adding a bounded Gemini listwise rerank step (`rerankStep`, `google:gemini-3.5-flash-lite`) over a merged candidate pool of up to 30 chunks (`VECTOR_SEARCH_LIMIT = 30`, `KEYWORD_SEARCH_LIMIT = 20`, `RERANK_CANDIDATE_LIMIT = 30`) before slicing to `MERGED_CONTEXT_LIMIT` (6) raised live TC1 accuracy on `"What is the club email address?"` from 0/1 to 10/10 and lifted tuning citations from 71.4% (30/42) to 90.5% (38/42) with zero fallback regression and +681 ms mean added end-to-end latency per question.

## Configuration tested

| Setting                 | Value                                                     | Rationale                                                                             |
| ----------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Embedding model         | `google:gemini-embedding-001@768`                         | Matches existing corpus vector cache (5,374 chunks)                                   |
| Chat answer model       | `google:gemini-3.5-flash-lite`                            | `AI_CHAT_FALLBACK_MODEL` unset for single-model attribution                           |
| Rerank model            | `google:gemini-3.5-flash-lite`                            | 550 ms mean latency vs 992 to 1,901 ms for `google:gemini-3.1-flash-lite`             |
| Vector / keyword limits | 30 / 20                                                   | Rank-22 (VI) and rank-23 (EN) email hits sit just outside top 20                      |
| Rerank candidate pool   | Top 15 RRF + remaining top vector up to 30                | Prevents 20 keyword-only hits from diluting high-vector matches to RRF rank 43 to 44  |
| Rerank output contract  | `{"top":[i1,i2,...]}` (up to 6 indexes)                   | ~18 output tokens keeps latency under 1,000 ms (vs ~250 tokens for full score arrays) |
| Snippet cap / timeout   | 1,200 chars per passage / 3,000 ms timeout                | Keeps chunk footers (3 of 10 email occurrences sit at offsets 952 to 1,020) visible   |
| Relevance gate skip     | Skips rerank if `<= 6` chunks or no vector match `>= 0.5` | Avoids wasted calls on small pools or below-threshold refusals                        |

## Why pool and model tuning were needed

Exploratory measurement across the 5,374-chunk private corpus showed three failure modes under an un-tuned setup (`VECTOR_SEARCH_LIMIT = 20`, 15 RRF candidates, 500-char snippets, `gemini-3.1-flash-lite` emitting full score arrays):

1. Both `"What is the club email address?"` (vector rank 23, cosine `0.6431`) and `"Địa chỉ email của câu lạc bộ là gì?"` (vector ranks 22 and 26, cosine `0.6894` and `0.6889`) had zero matches in top-50 keyword search, leaving zero email hits inside `VECTOR_SEARCH_LIMIT = 20` and pushing them to RRF rank 43 to 44 even at `50/50`.
2. Three of the 10 corpus chunks containing `fintechclub.sgs@rmit.edu.vn` place the email address at character offsets 952, 1,010, and 1,020 (corpus median length 815 chars, p95 length 1,336 chars), so a 500-char snippet cap truncates them.
3. Emitting scores for all 25 to 30 candidates (~250 output tokens) on `gemini-3.1-flash-lite` took 1,044 to 1,901 ms, whereas selecting only the top 6 candidate indexes (~18 output tokens) on `gemini-3.5-flash-lite` at 1,200 chars took 448 to 591 ms in warm probes while ranking the real email chunk first in every run.

## TC1: Repeated `"What is the club email address?"` (10 live runs)

Executed on the 5,374-chunk corpus with `eval/runner.ts` (`runEvaluation`, `rerank: false` once vs `rerank: true` across 10 consecutive runs):

| Run mode                          | Email present in answer |     Citation valid | Email chunk at rank 1 | Mean rerank ms | Median rerank ms | Mean total ms |
| --------------------------------- | ----------------------: | -----------------: | --------------------: | -------------: | ---------------: | ------------: |
| Rerank OFF (`--no-rerank`, 1 run) |              0/1 (0.0%) |         0/1 (0.0%) |                   0/1 |              0 |                0 |         1,730 |
| **Rerank ON (10 runs)**           |      **10/10 (100.0%)** | **10/10 (100.0%)** |    **10/10 (100.0%)** |        **550** |          **444** |     **1,045** |

Target met: `fintechclub.sgs@rmit.edu.vn` appeared in 10/10 runs (requirement: at least 9/10), with mean rerank step latency 550 ms (`p95 = 1,538 ms` across 10 runs, median `444 ms`).

## TC3: Tuning and no-answer evaluation (52 questions, `--no-rerank` vs ON)

Question set: the 40 tuning questions (`T01` to `T40`), EN and VI club email questions (`q-email-en`, `q-email-vi`), and the 10 no-answer questions (`N01` to `N10`), evaluated with `bun run eval --mode gateway` (`promptVersion = answer-v2`).

| Metric                                                                   |    Rerank OFF |     Rerank ON |     Delta |
| ------------------------------------------------------------------------ | ------------: | ------------: | --------: |
| Correct answers (email facts + false-fallback check)                     |    0.0% (0/3) |  100.0% (2/2) | +100.0 pp |
| Correct citations (all 42 answerable)                                    | 71.4% (30/42) | 90.5% (38/42) |  +19.0 pp |
| Correct citations (`T01` to `T40` only)                                  | 75.0% (30/40) | 90.0% (36/40) |  +15.0 pp |
| Correct fallbacks (`N01` to `N10`)                                       |  80.0% (8/10) |  80.0% (8/10) |   +0.0 pp |
| False fallbacks (answerable)                                             |             3 |             0 |        -3 |
| Recall@1 (all 42 answerable)                                             |  19.0% (8/42) | 35.7% (15/42) |  +16.7 pp |
| Recall@5 (all 42 answerable)                                             | 71.4% (30/42) | 81.0% (34/42) |   +9.5 pp |
| Recall@6 (all 42 answerable)                                             | 71.4% (30/42) | 92.9% (39/42) |  +21.4 pp |
| Recall@1 (`T01` to `T40` only)                                           |  20.0% (8/40) | 32.5% (13/40) |  +12.5 pp |
| Recall@6 (`T01` to `T40` only)                                           | 75.0% (30/40) | 92.5% (37/40) |  +17.5 pp |
| MRR (all 42 answerable)                                                  |         0.367 |         0.563 |    +0.196 |
| Mean total latency per question                                          |        930 ms |      1,611 ms |   +681 ms |
| Median total latency per question                                        |        747 ms |      1,288 ms |   +541 ms |
| First-pass `rerank` step latency mean (`52` questions; `57` total calls) |          0 ms |        667 ms |   +667 ms |

Per-question highlights from `eval:compare` (IDs only):

- Retrieval rank improved on 23 questions (`T01`, `T02`, `T05`, `T06`, `T09`, `T10`, `T13`, `T14`, `T15`, `T17`, `T20`, `T27`, `T29`, `T30`, `T31`, `T32`, `T33`, `T34`, `T37`, `T38`, `T40`, `q-email-en`, `q-email-vi`) and declined on 9 (`T04`, `T08`, `T11`, `T12`, `T16`, `T22`, `T23`, `T26`, `T36`), while citation validity improved on 10 (`T01`, `T05`, `T06`, `T10`, `T17`, `T31`, `T32`, `T37`, `q-email-en`, `q-email-vi`) vs 2 regressions (`T12`, `T24`) for a net gain of +8 valid citations (+19.0 pp).
- Five answerable questions triggered the informal-rewrite retry loop and incurred a second rerank call (57 rerank calls total across 52 questions).

## Estimated cost per query

At the Gemini 3.5 Flash-Lite list pricing already used in `web/src/server/eval/citationSupport.ts` (\$0.30 / 1M input tokens, \$2.50 / 1M output tokens), one 30-candidate rerank call at 1,200 chars uses ~5,618 input tokens and ~18 output tokens:

- Input cost: `5,618 * $0.30 / 1,000,000 = $0.001685`
- Output cost: `18 * $2.50 / 1,000,000 = $0.000045`
- Estimated cost per reranked query: **~\$0.00173** (~0.17 cents, or ~\$1.73 per 1,000 reranked queries). Below-threshold queries and pools of `<= 6` chunks incur \$0.00.
