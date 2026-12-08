# Top-K Context Window Benchmark (`#122`, `PBI-020.3`)

Date: 2026-12-04
Baseline commit: `5b94110`
Corpus: `5,374` real EBMB chunks (`300` tokens, `20%` overlap, pipeline `v3`) in `PostgreSQL 17.11` (`en_US.UTF-8` locale)
Models: `google:gemini-embedding-001@768` + `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL=""`)
Dataset: `50` official questions (`40` tuning + `10` no-answer)

## 1. Retrieval Recall versus Candidate Pool and `MERGED_CONTEXT_LIMIT` (`K`)

`createSearchStep` fetches `VECTOR_SEARCH_LIMIT = 20` and `KEYWORD_SEARCH_LIMIT = 20` candidates in parallel, and `mergeRrf` (`RRF_K = 60`) slices to `MERGED_CONTEXT_LIMIT` (`K`). We compared `K` in `{5, 6, 10, 20}` at the production `20/20` pool and checked a `40/40` pool as a sensitivity check.

| Pool (`vec` / `kw`) |        Prompt `K` | `Recall@5` |          `Recall@K` |   `MRR@K` | Mean Chunk Chars in Prompt |
| ------------------- | ----------------: | ---------: | ------------------: | --------: | -------------------------: |
| `20` / `20`         |               `5` |      72.5% |     72.5% (`29/40`) |     0.383 |                      4,994 |
| **`20` / `20`**     | **`6` (current)** |  **72.5%** | **72.5% (`29/40`)** | **0.383** |                  **6,129** |
| `20` / `20`         |              `10` |      72.5% |     77.5% (`31/40`) |     0.390 |                     10,214 |
| `20` / `20`         |              `20` |      72.5% | **87.5% (`35/40`)** |     0.398 |                     20,302 |
| `40` / `40`         |               `5` |      67.5% |     67.5% (`27/40`) |     0.370 |                      5,005 |
| `40` / `40`         |               `6` |      65.0% |     72.5% (`29/40`) |     0.378 |                      6,168 |
| `40` / `40`         |              `10` |      65.0% |     80.0% (`32/40`) |     0.387 |                     10,277 |
| `40` / `40`         |              `20` |      65.0% |     87.5% (`35/40`) |     0.393 |                     20,414 |

Increasing the per-branch fetch pool from `20` to `40` drops `Recall@5` (`72.5%` to `65.0%`) because noisy `OR` keyword ranks (`21` to `40`) displace high-scoring vector chunks inside RRF. Keeping `20` per branch is strictly cleaner.

## 2. End-to-End Gateway Accuracy, Latency, and Token Cost (`google:gemini-3.5-flash-lite`)

Cost is calculated from measured `inputTokens` and `outputTokens` across all `50` questions at standard `gemini-3.5-flash-lite` pricing (`$0.30` per `1M` input tokens and `$2.50` per `1M` output tokens), projected to `9,000` answers against FinThropic's `USD 30` total AI API budget (`0001-stack.md`). Latency below measures the live LLM generation step (`generateText`, excluding embedding and local SQL search; full-pipeline baseline latency in `eval/baseline.json` is `842 ms` median and `1,375 ms` `p95`).

|               `K` | `Recall@K` (`n = 40`) | Correct Citations (`n = 40`) | Valid Markers | Fallbacks (`n = 10`, false fb) | Mean In / Out Tokens (`p95` In) | Cost per `9,000` (`In + Out`) | Share of `USD 30` Budget | LLM `p50` / `p95` (`ms`) |
| ----------------: | --------------------: | ---------------------------: | ------------: | -----------------------------: | ------------------------------: | ----------------------------: | -----------------------: | -----------------------: |
|               `5` |       72.5% (`29/40`) |                29/40 (72.5%) |         92.5% |                     9/10 (`3`) |           1,642 / 101 (`2,594`) |   **$6.70** (`$4.43 + $2.27`) |                    22.3% |              912 / 1,670 |
| **`6` (current)** |   **72.5% (`29/40`)** |            **29/40 (72.5%)** |     **95.0%** |                 **8/10 (`2`)** |       **2,009 / 108 (`3,126`)** |   **$7.86** (`$5.42 + $2.44`) |                **26.2%** |          **894 / 1,545** |
|              `10` |       77.5% (`31/40`) |                28/40 (70.0%) |         90.0% |                     8/10 (`3`) |           3,259 / 103 (`5,009`) |  **$11.12** (`$8.80 + $2.32`) |                    37.1% |              946 / 1,455 |
|              `20` |       87.5% (`35/40`) |                33/40 (82.5%) |         95.0% |                     8/10 (`1`) |           6,341 / 118 (`9,135`) | **$19.77** (`$17.12 + $2.64`) |                **65.9%** |            1,034 / 1,769 |

95% Wilson score confidence intervals for `Correct citations` (`n = 40`):

- `K = 5` and `K = 6` (`29/40 = 72.5%`): `[57.2%, 83.9%]` (matching `eval/baseline.json`).
- `K = 10` (`28/40 = 70.0%`): `[54.6%, 81.9%]`.
- `K = 20` (`33/40 = 82.5%`): `[68.1%, 91.3%]`.

Cost and budget observations:

- At `300`-token chunks, `K = 20` sends `6,341` mean input tokens per answer (`3.16x` `K = 6`) and consumes `$19.77` (`65.9%` of the entire `USD 30` budget for `9,000` answers alone, before follow-up rewrites, document indexing, and evaluations). Under the earlier `500`-token chunk target (`1.41x` average chunk characters in ADR `0019`, up to `1.67x` on full-token chunks), `K = 20` would reach `~$27` to `$33+` for `9,000` answers, consistent with `#122`'s `USD 36` warning on the draft model and chunk size.
- `K = 10` costs `+$3.26` (`+41.5%`) over `K = 6` while delivering `28/40` citations (`3` false fallbacks) vs `29/40` (`2` false fallbacks) at `K = 6`.
- Why `K = 20` reaches `87.5%` recall (`33/40` citations): in the current un-deduplicated corpus (`ADR 0019`), duplicate rulebook copies consume top slots (`791` extra exact-duplicate chunks across `355` duplicate text groups, `348` spanning distinct files), pushing distinct passages down into slots `7` to `20`. Once `#149` removes identical chunks across files, those lower slots naturally promote into top `6` without paying `3.16x` token cost on every question.

## 3. Summary

1. `K = 6` (`MERGED_CONTEXT_LIMIT = 6`) stays comfortably within budget (`$7.86` per `9,000` answers = `26.2%` of `USD 30`), matches `eval/baseline.json` (`29/40` citations, `8/10` fallbacks, `95.0%` valid markers), and improves over `K = 5` (`false fallbacks 3` to `2`, `validMarkerRate 92.5%` to `95.0%`) for `+$1.16`.
2. `K = 20` spends `65.9%` of the entire `USD 30` budget on generation alone (`$19.77`), largely to work around duplicate chunks that `#149` removes at the source.
3. Re-test `K = 6` versus `K = 10` (`$11.12`) after `#149` lands.
