# Relevance Gate Benchmark: Cosine Threshold versus Reranker Score (`#123`, `PBI-020.4`)

Date: 2026-12-04
Baseline commit: `5b94110`
Corpus: `5,374` real EBMB chunks (`300` tokens, `20%` overlap, pipeline `v3`) in `PostgreSQL 17.11` (`en_US.UTF-8` locale)
Dataset: `50` official questions (`40` answerable + `10` no-answer)
Models: `google:gemini-embedding-001@768` (cosine), `jinaai/jina-reranker-v2-base-multilingual` (`onnx/model_int8.onnx` and unquantized `onnx/model.onnx` `fp32` on CPU), `BAAI/bge-reranker-v2-m3` (`onnx/model_int8.onnx` on CPU), and `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL=""` pointwise scorer)

## 1. Score Distributions (`40` Answerable versus `10` No-Answer)

| Scorer                                     | Group             |  `min` |  `p10` | `median` |  `p90` |  `max` |    ROC-AUC | Best Cutoff |                Misclassified (`n = 50`) |
| ------------------------------------------ | ----------------- | -----: | -----: | -------: | -----: | -----: | ---------: | ----------: | --------------------------------------: |
| **Top-1 Cosine (`gemini-embedding-001`)**  | Answerable (`40`) | 0.7119 | 0.7232 |   0.7618 | 0.7867 | 0.8102 | **0.9700** |  **0.7075** | **1 / 50 (2.0%)** (`0` ans, `1` no-ans) |
| **Top-1 Cosine (`gemini-embedding-001`)**  | No-answer (`10`)  | 0.5920 | 0.5920 |   0.6861 | 0.7030 | 0.7462 |            |             |                                         |
| `Jina v2` (`int8`, `top-1` prob)           | Answerable (`40`) | 0.0266 | 0.1326 |   0.5517 | 0.7963 | 0.9066 |     0.8125 |      0.1092 |    6 / 50 (12.0%) (`1` ans, `5` no-ans) |
| `Jina v2` (`int8`, `top-1` prob)           | No-answer (`10`)  | 0.0463 | 0.0463 |   0.1239 | 0.6272 | 0.6514 |            |             |                                         |
| `Jina v2` (`fp32`, `top-1` prob)           | Answerable (`40`) | 0.0266 | 0.1383 |   0.5521 | 0.8036 | 0.9115 |     0.8125 |      0.1111 |    6 / 50 (12.0%) (`1` ans, `5` no-ans) |
| `Jina v2` (`fp32`, `top-1` prob)           | No-answer (`10`)  | 0.0494 | 0.0494 |   0.1252 | 0.6339 | 0.6541 |            |             |                                         |
| `Jina v2` (`int8`, `max` top-`6` prob)     | Answerable (`40`) | 0.0729 | 0.2627 |   0.5989 | 0.8309 | 0.9066 |     0.8400 |      0.2367 |    7 / 50 (14.0%) (`2` ans, `5` no-ans) |
| `Jina v2` (`int8`, `max` top-`6` prob)     | No-answer (`10`)  | 0.0524 | 0.0524 |   0.2789 | 0.6272 | 0.6514 |            |             |                                         |
| `BGE-reranker-v2-m3` (`int8`, `top-1`)     | Answerable (`40`) | 0.0001 | 0.0033 |   0.6288 | 0.9810 | 0.9918 |     0.8300 |      0.0012 |    7 / 50 (14.0%) (`2` ans, `5` no-ans) |
| `BGE-reranker-v2-m3` (`int8`, `top-1`)     | No-answer (`10`)  | 0.0001 | 0.0001 |   0.0017 | 0.4248 | 0.9125 |            |             |                                         |
| `BGE-reranker-v2-m3` (`int8`, `max top-6`) | Answerable (`40`) | 0.0001 | 0.0073 |   0.7963 | 0.9881 | 0.9947 |     0.8475 |      0.0064 |    7 / 50 (14.0%) (`3` ans, `4` no-ans) |
| `BGE-reranker-v2-m3` (`int8`, `max top-6`) | No-answer (`10`)  | 0.0001 | 0.0001 |   0.0053 | 0.4248 | 0.9125 |            |             |                                         |
| `Gemini Flash-Lite` (`top-1`, `0` to `1`)  | Answerable (`40`) |  0.000 |    n/a |    1.000 |    n/a |  1.000 |     0.9137 |       0.250 |     3 / 50 (6.0%) (`2` ans, `1` no-ans) |
| `Gemini Flash-Lite` (`top-1`, `0` to `1`)  | No-answer (`10`)  |  0.000 |    n/a |    0.000 |    n/a |  1.000 |            |             |                                         |
| `Gemini Flash-Lite` (`top-6`, `0` to `1`)  | Answerable (`40`) |  0.000 |    n/a |    1.000 |    n/a |  1.000 |     0.9337 |       0.250 |     3 / 50 (6.0%) (`1` ans, `2` no-ans) |
| `Gemini Flash-Lite` (`top-6`, `0` to `1`)  | No-answer (`10`)  |  0.000 |    n/a |    0.000 |    n/a |  1.000 |            |             |                                         |

## 2. Gate Accuracy, Errors, Latency, and Cost (`9,000` Queries)

Jina API pricing uses `$0.05` per `1M` tokens (`1,684` mean tokens/query for top-`6` = `$0.76` per `9,000` queries); Cohere Rerank 4 Fast list price uses `$2.00` per `1,000` searches (`$18.00` per `9,000`); Gemini 3.5 Flash-Lite uses `$0.30` / `$2.50` per `1M` input / output tokens. Two-stage costs scale by the empirical Stage-1 pass rate (`42 / 50 = 84%` at `Cos >= 0.70`, `41 / 50 = 82%` at `Cos >= 0.7075`).

| Gate Option                                            | Misclassified (`n = 50`) | Gate Accuracy (95% Wilson CI) | Answerable Rejected | No-Answer Passed                    | Extra Latency (`p50 / p95`) |       Extra Cost / `9,000` Queries |
| ------------------------------------------------------ | -----------------------: | ----------------------------: | ------------------- | ----------------------------------- | --------------------------: | ---------------------------------: |
| Cosine `>= 0.50` (current draft)                       |          10 / 50 (20.0%) |      80.0% (`[67.0%, 88.8%]`) | none                | `N01` to `N10` (`10`)               |                      `0 ms` |                            `$0.00` |
| Cosine `>= 0.68`                                       |           7 / 50 (14.0%) |      86.0% (`[73.8%, 93.0%]`) | none                | `N01, N03, N05, N07` to `N10` (`7`) |                      `0 ms` |                            `$0.00` |
| Cosine `>= 0.70`                                       |            2 / 50 (4.0%) |      96.0% (`[86.5%, 98.9%]`) | none                | `N01, N05` (`2`)                    |                      `0 ms` |                            `$0.00` |
| **Cosine `>= 0.7075` (best cutoff)**                   |        **1 / 50 (2.0%)** |  **98.0% (`[89.5%, 99.6%]`)** | **none**            | `N05` (`1`)                         |                  **`0 ms`** |                        **`$0.00`** |
| Cosine `>= 0.72`                                       |            3 / 50 (6.0%) |      94.0% (`[83.8%, 97.9%]`) | `T07, T37` (`2`)    | `N05` (`1`)                         |                      `0 ms` |                            `$0.00` |
| `Jina v2 int8` (`top-1 >= 0.109`)                      |           6 / 50 (12.0%) |      88.0% (`[76.2%, 94.4%]`) | `T05` (`1`)         | `N01, N02, N03, N09, N10` (`5`)     |  `192 / 411 ms` (CPU top-6) | `$0.76` (Jina) / `$18.00` (Cohere) |
| `Jina v2 int8` (`top-1 >= 0.50`)                       |          18 / 50 (36.0%) |      64.0% (`[50.1%, 75.9%]`) | `16` questions      | `N01, N02` (`2`)                    |              `192 / 411 ms` |                `$0.76` to `$18.00` |
| `Jina v2 int8` (`max top-6 >= 0.237`)                  |           7 / 50 (14.0%) |      86.0% (`[73.8%, 93.0%]`) | `T05, T36` (`2`)    | `N01, N02, N03, N09, N10` (`5`)     |              `192 / 411 ms` |                `$0.76` to `$18.00` |
| `BGE-reranker-v2-m3` (`top-1 >= 0.0012`)               |           7 / 50 (14.0%) |      86.0% (`[73.8%, 93.0%]`) | `T05, T15` (`2`)    | `N01, N02, N03, N05, N10` (`5`)     |  `429 / 550 ms` (CPU top-6) |                  hosted / self-CPU |
| `Gemini` (`top-1 >= 0.30`)                             |            3 / 50 (6.0%) |      94.0% (`[83.8%, 97.9%]`) | `T02, T10` (`2`)    | `N01` (`1`)                         |              `723 / 846 ms` |     `$0.85` (`302` in / `1.6` out) |
| `Gemini` (`top-6 >= 0.30`)                             |            3 / 50 (6.0%) |      94.0% (`[83.8%, 97.9%]`) | `T10` (`1`)         | `N01, N03` (`2`)                    |              `732 / 873 ms` |   `$4.85` (`1,783` in / `1.8` out) |
| Two-stage: `Cos >= 0.70` then `Jina top-1 >= 0.109`    |            2 / 50 (4.0%) |      96.0% (`[86.5%, 98.9%]`) | `T05` (`1`)         | `N01` (`1`)                         |        `~192 ms` (on `84%`) |               `~$0.64` to `$15.12` |
| Two-stage: `Cos >= 0.70` then `Gemini top-6 >= 0.30`   |            2 / 50 (4.0%) |      96.0% (`[86.5%, 98.9%]`) | `T10` (`1`)         | `N01` (`1`)                         |        `~732 ms` (on `84%`) |                           `~$4.07` |
| Two-stage: `Cos >= 0.7075` then `Gemini top-6 >= 0.30` |            1 / 50 (2.0%) |      98.0% (`[89.5%, 99.6%]`) | `T10` (`1`)         | none                                |        `~732 ms` (on `82%`) |                           `~$3.98` |

## 3. Why Cosine Beats the Cross-Encoders on FinThropic's Corpus

1. **Cross-lingual bias in multilingual cross-encoders (not a quantization artifact):** On the `18` English answerable questions, `jina-reranker-v2-base-multilingual` (`int8`) scores `median = 0.7301` (`min = 0.1326`), whereas on the `22` Vietnamese questions whose gold passages are English PDFs, its median drops to `0.4139` (`min = 0.0266` on `T05` top-1 and `0.0729` on `max` top-`6`). Unquantized `fp32` `Jina v2` behaves identically (`EN median = 0.7343`, `VI median = 0.4154`, `ROC-AUC = 0.8125`, `6 / 50` errors), and `BAAI/bge-reranker-v2-m3` (`int8`) shows the same pattern (`EN median = 0.8443`, `VI median = 0.4471`, `min = 0.00013`, `ROC-AUC = 0.8300`, `7 / 50` errors). Meanwhile, `gemini-embedding-001@768` cosine aligns English (`0.712` to `0.802`, median `0.760`) and Vietnamese (`0.726` to `0.810`, median `0.765`) in a single vector space.
2. **Domain-adjacent no-answer traps:** No-answer questions `N01` (`cos = 0.7030`) and `N02` (`cos = 0.6687`) share club vocabulary with retrieved chunks, fooling `Jina` (`0.6272` and `0.6514`), `BGE-M3` (`0.9125` on `N01`), and `Gemini top-1` (`1.0` on `N01`) as well as causing the two fallback misses (`8/10`) in `eval/baseline.json`. The sole no-answer question above `0.7075` (`N05`, `cos = 0.7462`) was already cleanly refused by `generateStep` in `eval/baseline.json`.
3. **Optional rerank-for-ranking note (`PBI-032`):** Re-sorting the `20`-candidate pool down to top-`6` moved `Recall@1` to `30.0%` (`Jina`, `0.466` `MRR@6`, `77.5%` `Recall@5`/`Recall@6` at `642 ms` `int8` / `709 ms` `fp32` CPU p50) and lifted `Recall@5`/`Recall@6` to `80.0%` (`BGE-M3`, `17.5%` `Recall@1`, `0.408` `MRR@6` at `1,422 ms` CPU p50). That `+5.0` to `+7.5 pp` recall shift does not justify mandatory `PBI-032` complexity in Sprint 3, especially before `#149` removes duplicate chunks.
