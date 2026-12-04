# 0030 Keep a cosine-only relevance gate and tune RELEVANCE_THRESHOLD

Status: proposed
Date: 2026-12-04 Decided by: AI/RAG 3 (Minh Long)

## Context

`web/src/server/modules/chat/rag/steps/threshold.step.ts` gates generation on top vector cosine similarity against a provisional draft `RELEVANCE_THRESHOLD = 0.5` (`chat.constants.ts`). Issue `#123` (`PBI-020.4`) compares top-`1` cosine (`google:gemini-embedding-001@768`) against multilingual cross-encoder rerankers (`jinaai/jina-reranker-v2-base-multilingual` in both `int8` and unquantized `fp32` ONNX, plus `BAAI/bge-reranker-v2-m3`) and an in-gateway LLM relevance scorer (`google:gemini-3.5-flash-lite`) across the `40` answerable and `10` no-answer official questions (`5,374` EBMB chunks, `PostgreSQL 17.11` `en_US.UTF-8`) to choose between cosine only, reranker only, or cosine then reranker, and decide whether `PBI-032` becomes `Must`. Full per-option tables are recorded in [eval/benchmarks/relevance-gate.md](../../eval/benchmarks/relevance-gate.md).

## Score Distributions (`40` Answerable vs `10` No-Answer)

| Scorer                                 | Answerable (`n = 40`: `min / median / max`) | No-Answer (`n = 10`: `min / median / max`) |    ROC-AUC | Best Cutoff |                Misclassified (`n = 50`) |
| -------------------------------------- | ------------------------------------------: | -----------------------------------------: | ---------: | ----------: | --------------------------------------: |
| **Top-1 Cosine (`gemini-embedding`)**  |              `0.7119` / `0.7618` / `0.8102` |             `0.5920` / `0.6861` / `0.7462` | **0.9700** |  **0.7075** | **1 / 50 (2.0%)** (`0` ans, `1` no-ans) |
| `Jina v2` (`int8`, `top-1` prob)       |              `0.0266` / `0.5517` / `0.9066` |             `0.0463` / `0.1239` / `0.6514` |     0.8125 |      0.1092 |    6 / 50 (12.0%) (`1` ans, `5` no-ans) |
| `Jina v2` (`fp32`, `top-1` prob)       |              `0.0266` / `0.5521` / `0.9115` |             `0.0494` / `0.1252` / `0.6541` |     0.8125 |      0.1111 |    6 / 50 (12.0%) (`1` ans, `5` no-ans) |
| `BGE-reranker-v2-m3` (`int8`, `top-1`) |              `0.0001` / `0.6288` / `0.9918` |             `0.0001` / `0.0017` / `0.9125` |     0.8300 |      0.0012 |    7 / 50 (14.0%) (`2` ans, `5` no-ans) |
| `Gemini Flash-Lite` (`top-6`, `0..1`)  |                 `0.000` / `1.000` / `1.000` |                `0.000` / `0.000` / `1.000` |     0.9337 |       0.250 |     3 / 50 (6.0%) (`1` ans, `2` no-ans) |

## Options

1. **Cosine only with tuned cutoff (`0.70` to `0.7075`) (chosen):**
   - **Separation:** `gemini-embedding-001@768` top-`1` cosine achieves `ROC-AUC = 0.9700`. At `bestCutoff = 0.7075`, only `1 / 50` (`2.0%`) is misclassified (`0` answerable rejected, `1` no-answer `N05` passed, which `generateStep` already refused in `eval/baseline.json`). A rounded `0.70` misclassifies `2 / 50` (`4.0%`), compared to `10 / 50` (`20.0%`) at the current draft `0.50`.
   - **Cost and latency:** `$0.00` extra cost and `0 ms` extra latency, stopping `8` to `9` of `10` no-answer questions before calling `generateStep`.
2. **Reranker only (`Jina v2`, `BGE-M3`, or `Gemini Flash-Lite` pointwise):**
   - **Separation:** worse than cosine on every metric (`6 / 50` to `7 / 50` errors for cross-encoders, `3 / 50` for `Gemini`). Both `Jina v2` (`int8` and unquantized `fp32` identically at `AUC = 0.8125`) and `BGE-M3` (`AUC = 0.8300`) score much lower on Vietnamese queries targeting English PDFs (`median = 0.415` and `0.447`) than English queries (`median = 0.734` and `0.844`), while domain-adjacent no-answer traps score up to `0.654` (`Jina`) and `0.913` (`BGE-M3`).
   - **Cost and latency:** `+$0.76` to `$4.85` per `9,000` queries (`$18.00` for Cohere Rerank 4 Fast at `$2.00` per `1,000` searches) and `+192 to +732 ms` p50 latency.
3. **Two-stage (`Cosine >= 0.70` or `0.7075` then reranker or Gemini gate):**
   - **Separation and cost:** `Cos >= 0.70` then `Jina` (`>= 0.109`) or `Gemini top-6` (`>= 0.30`) misclassifies `2 / 50` (`4.0%`), and `Cos >= 0.7075` then `Gemini top-6` ties cosine alone at `1 / 50` (`2.0%`, rejecting `T10`), while adding `~$0.64` to `$15.12` per `9,000` queries and `+192` to `+732 ms` latency on the `82%` to `84%` of queries passing Stage 1.

## Decision

Keep Option 1 (`Cosine only` in `thresholdStep`) and do **not** make `PBI-032` a `Must` for the relevance gate (`rerankStep` remains a no-op pass-through). Recommend raising `RELEVANCE_THRESHOLD` from `0.5` to `0.70` (or `0.707` after hold-out calibration) in a follow-up configuration change once verified on the `20` hold-out questions (`PBI-027`).

## Consequences

- **Simpler, faster, cheaper pipeline:** Avoids a second network hop or external reranker provider (`$0` gate cost, `0 ms` latency), preserving budget under `USD 30`.
- **Hold-out calibration needed:** Only `0.009` separates the highest rejected no-answer (`N01 = 0.7030`) from the lowest answerable (`T07 = 0.7119`) on the `50`-question set, and the `20` hold-out questions (`#96`) are not in the repository. Verify `[0.68, 0.70, 0.707]` on the hold-out set before shipping the final threshold value.
- **Known edge cases remain tracked:** Pure keyword-only acronym queries (`score = 0` when absent from vector top-`20`) and model swaps (`embeddingModel`) still require re-calibrating `RELEVANCE_THRESHOLD`.
