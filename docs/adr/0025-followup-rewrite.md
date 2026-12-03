# 0025 Keep follow-up question rewriting enabled in the answering pipeline

Status: proposed
Date: 2026-12-03 Decided by: AI/RAG 3 (Minh Long)

## Context

Issue `#146` (`PBI-030.1`) added `createRewriteFollowUpStep` to `createRagSteps` in `web/src/server/modules/chat/rag/pipeline.ts` so multi-turn follow-up questions with pronouns or ellipsis are rewritten into standalone queries before `embedQuestion` and `search`. When `history` is empty, `rewriteFollowUp` returns early without calling the language model.

Issue `#148` (`PBI-030.3`) evaluates whether this step causes any regression on standalone questions and measures its retrieval, citation, answer, latency, and model-call impact on grounded multi-turn follow-up pairs, using `google:gemini-embedding-001@768` and `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL` unset, `5,374` chunks at `300` tokens and `20%` overlap, `k = 60`, top-`6` context, `RELEVANCE_THRESHOLD = 0.5`, `REWRITE_HISTORY_TURNS = 3`, `REWRITE_TIMEOUT_MS = 5000`).

To run this comparison reproducibly through the existing harness, `web/src/server/eval/` gained optional `history` turns in `inputs.ts`, a `rewrite` toggle and rewrite/model-call tracking in `runner.ts`, and a `no-rewrite` CLI toggle in `run.ts`, keeping default behavior unchanged when `history` is omitted.

## Options

- **(a) Keep `rewriteFollowUp` enabled by default in `createRagSteps`:** skips the rewrite model call in `0 ms` on standalone turns (`history` empty), and invokes `google:gemini-3.5-flash-lite` (`REWRITE_HISTORY_TURNS = 3` turns, `5,000 ms` timeout) whenever earlier turns exist. Cost: `+1` language-model call and `~638 ms` mean latency (`918 ms` max observed) on follow-up turns only.
- **(b) Disable `rewriteFollowUp` and pass raw follow-up text directly to embedding and keyword search:** saves `1` model call and `~627 ms` per follow-up turn, but leaves pronouns, ordinals, and omitted nouns unresolved, dropping `Recall@5` by `40.0 pp` (`90.0%` to `50.0%`) and causing extra false fallbacks.
- **(c) Shrink the rewrite window from `REWRITE_HISTORY_TURNS = 3` (`6` messages) to `1` turn (`2` messages):** reduces prompt tokens slightly on multi-turn chats, but drops antecedents introduced two turns earlier (tested on two-turn pair `F09`, where `1`-turn truncation left the pronoun unresolved and lowered top-`1` vector similarity from `0.750` to `0.688`).

## Measurements

### Standalone tuning and no-answer set (`40 + 10 = 50` questions, empty `history`)

Measured across `T01` to `T40` (answerable) and `N01` to `N10` (no-answer) on commit `0c679384f68f` with local eval-flag changes (`eval:compare` and `runner.ts` timings):

| Configuration            |         Recall@1 |          Recall@5 |          Recall@6 |       MRR | Correct citations |          Correct fallbacks |  KW zero-result | Rewrite calls | Avg total ms |
| ------------------------ | ---------------: | ----------------: | ----------------: | --------: | ----------------: | -------------------------: | --------------: | ------------: | -----------: |
| Rewrite OFF              |     20.0% (8/40) |     72.5% (29/40) |     72.5% (29/40) |     0.383 |     28/40 (70.0%) |     8/10 (80.0%, false: 2) |     0/50 (0.0%) |          0/50 |          895 |
| **Rewrite ON (default)** | **20.0% (8/40)** | **72.5% (29/40)** | **72.5% (29/40)** | **0.383** | **29/40 (72.5%)** | **8/10 (80.0%, false: 2)** | **0/50 (0.0%)** |      **0/50** |      **867** |

- **Zero retrieval or fallback regression:** all `50` questions recorded identical `firstHitRank`, `vectorHitRank`, `keywordHitRank`, `top1VectorSimilarity`, `outcome`, and `fallbackCorrect` values across both runs (`95%` Wilson CI on `Recall@5`: `[57%, 84%]` in both runs).
- **Zero standalone overhead:** `rewriteFollowUp` returned early on `50/50` questions (`rewrittenCount = 0`, `rewriteModelCalls = 0`, `totalRewriteMs = 0 ms`, `50` total model calls in both runs).
- **Per-question delta (`OFF -> ON`):** `retrieval +: none | -: none`, `answers +: none | -: none`, `citations +: T08 | -: none`, `fallbacks +: none | -: none`. On `T08` (rank `5` in both runs), generator sampling omitted a `[n]` bracket once when rewrite was OFF and cited normally when rewrite was ON, matching the clean `main` baseline (`29/40 = 72.5%`). As on `main`, `correctAnswers` reads `0/2` (`0.0%`, `95%` CI `[0%, 66%]`) because `T10` and `T15` are false fallbacks and the `38` answered tuning rows lack `expectedFacts` pending manual review.

### Grounded follow-up pairs (`10` pairs `F01` to `F10`, with prior `history`)

Ten answerable follow-up pairs grounded in the EBMB corpus (`6` English, `3` Vietnamese with diacritics, `1` Vietnamese without diacritics; `8` PDF pages and `2` DOCX sections; `9` single-turn and `1` two-turn conversation `F09`) evaluated with earlier conversation `history` supplied to the pipeline:

| Configuration       |         Recall@1 |         Recall@5 |         Recall@6 |        MRR |  Correct answers | Correct citations | False fallbacks |  KW zero-result |             Model calls | Avg total ms |
| ------------------- | ---------------: | ---------------: | ---------------: | ---------: | ---------------: | ----------------: | --------------: | --------------: | ----------------------: | -----------: |
| Rewrite OFF         |     30.0% (3/10) |     50.0% (5/10) |     50.0% (5/10) |      0.383 |     7/10 (70.0%) |      5/10 (50.0%) |               3 |     0/10 (0.0%) |      10 (0 rw + 10 gen) |        1,541 |
| **Rewrite ON**      | **30.0% (3/10)** | **90.0% (9/10)** | **90.0% (9/10)** |  **0.583** | **9/10 (90.0%)** |  **7/10 (70.0%)** |           **1** | **0/10 (0.0%)** | **20 (10 rw + 10 gen)** |    **2,168** |
| Delta (`OFF -> ON`) |          +0.0 pp |     **+40.0 pp** |     **+40.0 pp** | **+0.200** |     **+20.0 pp** |      **+20.0 pp** |          **-2** |         +0.0 pp |         +10 (+1.0/turn) |         +627 |

95% Wilson confidence intervals (`n = 10`):

- **`Recall@5`:** `[24%, 76%]` (OFF) to `[60%, 98%]` (ON).
- **`Correct citations`:** `[24%, 76%]` (OFF) to `[40%, 89%]` (ON).
- **`Correct answers`:** `[40%, 89%]` (OFF) to `[60%, 98%]` (ON).

Language breakdown (`Recall@5` and `Correct citations`):

- **English (`n = 6`):** `Recall@5` improved from `3/6` to `6/6` (`+50.0 pp`), `Correct citations` from `3/6` to `5/6` (`+33.3 pp`), and `Correct answers` from `4/6` to `5/6`.
- **Vietnamese with diacritics (`n = 3`):** `Recall@5` improved from `2/3` to `3/3` (`+33.3 pp`), `Correct answers` from `2/3` to `3/3`, and `Correct citations` stayed `2/3`.
- **Vietnamese without diacritics (`n = 1`, `F10`):** `Recall@5` stayed `0/1` against the canonical PDF gold label (`Correct answers` `1/1`, `Correct citations` `0/1`). Inspecting the run showed the rewrite step resolved the anaphoric reference and restored Vietnamese tone marks, placing the duplicate `.docx` copy of the same rule at rank `1` (`ans = ok`) while pushing the canonical PDF page outside top `6` (same `.docx`/PDF duplicate effect noted in ADR 0019).

Per-question deltas (`eval:compare`, `OFF -> ON`):

- **Retrieval improved (`4`):** `F01` (`miss -> 2`), `F04` (`miss -> 1`), `F06` (`miss -> 2`), and `F07` (`miss -> 1`). All four involved cross-turn pronouns, ordinals, or temporal connectors where standalone search failed without the prior turn.
- **Retrieval rank shifted within top `2` (`2`):** `F02` (`1 -> 2`) and `F08` (`1 -> 2`), where a duplicate `.docx` or sibling document ranked `#1` above the canonical gold chunk at `#2`.
- **Answers improved (`3`) and regressed (`1`):** `F01`, `F04`, and `F07` moved from false fallback to accurate cited answers. Only `F09` regressed on answer/citation (`1 -> 1` retrieval, top-`1` cosine `0.750`) because its two-part follow-up spanned consecutive chunks in the same section and only one of the two required chunks remained inside the top-`6` merged list (`MERGED_CONTEXT_LIMIT = 6`), causing the generator to abstain conservatively rather than guess.
- **Citations improved (`4`) and regressed (`2`):** `F01`, `F04`, `F06`, and `F07` gained valid gold citations; `F02` stayed at rank `2` with a factually accurate answer (`ans = ok`) but omitted the `[n]` citation marker on that generation sample, and `F09` abstained as noted above.

### Latency and model-call impact

Measured in milliseconds across all runs (`eval/runner.ts` step timings, `10` live queries on follow-up pairs, `50` cached-embedding queries on the standalone set):

| Workload                       | Rewrite calls / q | Added rewrite ms (`min / p50 / mean / p95 / max`) | Total pipeline ms (`min / p50 / mean / p95 / max`) |
| ------------------------------ | ----------------: | ------------------------------------------------- | -------------------------------------------------- |
| Standalone `50` questions (ON) |    `0.0` (`0/50`) | `0 / 0 / 0.0 / 0 / 0`                             | `404 / 829 / 866.6 / 1,541 / 2,340`                |
| Follow-up `10` pairs (OFF)     |    `0.0` (`0/10`) | `0 / 0 / 0.0 / 0 / 0`                             | `1,025 / 1,586.5 / 1,541.1 / 1,809 / 1,809`        |
| Follow-up `10` pairs (ON)      |   `1.0` (`10/10`) | `386 / 605 / 637.7 / 918 / 918`                   | `1,792 / 2,190 / 2,167.6 / 2,465 / 2,465`          |

- Every standalone turn pays `0` extra model calls and `0 ms` latency.
- Every follow-up turn with non-empty history adds `1` chat-model call (`google:gemini-3.5-flash-lite`, short prompt bounded by `REWRITE_HISTORY_TURNS = 3`) and `637.7 ms` mean (`605 ms` median, `918 ms` max) before `embedQuestion`, raising mean end-to-end follow-up duration by `627 ms` (`1,541 ms -> 2,168 ms`) while staying well inside `REWRITE_TIMEOUT_MS = 5,000 ms`.
- **History window check (`F09`, `2` prior turns = `4` messages):** keeping `REWRITE_HISTORY_TURNS = 3` preserved the turn-`1` entity in the rewritten query (`top1VectorSimilarity = 0.750`). Truncating `F09` to `1` turn (`2` messages) dropped the turn-`1` antecedent, left the pronoun unresolved, and lowered `top1VectorSimilarity` to `0.688` (`-0.062`).

## Decision

Option (a). Keep `createRewriteFollowUpStep` enabled by default in `createRagSteps` with `REWRITE_HISTORY_TURNS = 3` (`6` messages) and `REWRITE_TIMEOUT_MS = 5,000` ms.

- On standalone queries (`history` empty), the early return guarantees zero extra model calls, zero added latency, and zero retrieval regression (`Recall@5 = 72.5%`, `MRR = 0.383`, `Correct citations = 29/40`).
- On multi-turn follow-ups, rewriting delivers `+40.0 pp` `Recall@5` (`50.0% -> 90.0%`), `+0.200` `MRR` (`0.383 -> 0.583`), `+20.0 pp` `Correct answers` (`70.0% -> 90.0%`), and `+20.0 pp` `Correct citations` (`50.0% -> 70.0%`) at a cost of `1` extra model call and `~638 ms` per follow-up turn.
- Keep the backward-compatible `history`, `rewrite` toggle, and rewrite/call-count metrics in `web/src/server/eval/` so future prompt or model changes can re-verify both standalone and follow-up sets with one command.

## Consequences

- **No degradation for first-turn chat:** new conversations continue paying `1` generation call and `~0.9 s` average pipeline latency once query embeddings are warm.
- **Follow-up latency budget:** multi-turn questions pay `2` chat-model calls (`rewriteFollowUp` + `generate`) and `~2.2 s` average end-to-end pipeline latency, with `REWRITE_TIMEOUT_MS = 5,000 ms` bounding worst-case stall and falling back silently to the unrewritten question.
- **Small sample and corpus follow-ups:** the follow-up set has `n = 10` pairs (`95%` Wilson CIs still overlap on `Recall@5`), and both duplicate `.docx`/PDF copies (`F10`) and multi-chunk context packing (`F09` under `MERGED_CONTEXT_LIMIT = 6`) remain retrieval bottlenecks tracked separately from rewriting. Re-evaluate follow-up behavior once PBI-030.2 (`#147`) connects stored conversation history end to end and on the hold-out set before pilot launch.
