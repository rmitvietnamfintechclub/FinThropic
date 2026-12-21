# 0041 Rerank merged candidates before answering

Status: proposed
Date: 2026-12-20 Decided by:

## Context

In the pre-rerank pipeline (`mergeRrfStep`), Reciprocal Rank Fusion over `VECTOR_SEARCH_LIMIT = 20` vector hits and `KEYWORD_SEARCH_LIMIT = 20` keyword hits trimmed directly to `MERGED_CONTEXT_LIMIT = 6` chunks. Across our 5,374-chunk corpus, short factual queries like `"What is the club email address?"` matched multiple blank forms, templates, and headings ahead of the concrete fact passage: the first chunk containing `fintechclub.sgs@rmit.edu.vn` sat at vector rank 23 (EN) and ranks 22 and 26 (VI) with zero top-50 keyword hits, so it was excluded before generation and returned the fallback reply (`0/1`). Even in wider `50/50` RRF, 20 keyword-only hits diluted vector-only matches down to RRF rank 43 to 44.

Issue `#466` (`PBI-032.1`, parent `#465`) asked to benchmark a bounded listwise reranker over more than 6 candidates before the final cut to 6, using an approved paid Gemini model, requiring `>= 9/10` on live TC1 (`fintechclub.sgs@rmit.edu.vn`), non-regression on the tuning set, and added latency below 1 second per question.

## Options

- **(a) Keep `mergeRrf` top 6 only (no reranker):** zero added cost or latency, but factual answers sitting outside RRF top 6 or at vector ranks 21 to 30 fail with `not_available` or wrong-template citations (baseline TC3: 71.4% correct citations, `0.367` MRR, `0/2` on EN/VI club email queries).
- **(b) Rerank 15 RRF candidates with full score arrays on `google:gemini-3.1-flash-lite`:** adds 1,044 to 1,901 ms due to ~250 output tokens, and RRF rank dilution still hides rank-22 to 26 vector hits when keyword search returns 20 non-matching hits.
- **(c) Chosen: expand `VECTOR_SEARCH_LIMIT = 30`, build a hybrid pool up to `RERANK_CANDIDATE_LIMIT = 30` (top 15 RRF + remaining top vector), and select top 6 with `google:gemini-3.5-flash-lite`:** prompts with 1,200-char snippets (`{"top":[i1,i2,...]}` output, ~18 output tokens) within a 3,000 ms timeout (`RERANK_TIMEOUT_MS`), skips below-threshold queries and `<= 6` pools, preserves original cosine scores for downstream generation, and falls back to strict merged RRF top 6 on timeout, error, or invalid output.

## Decision

Implement `gatewayReranker` (`google:gemini-3.5-flash-lite`, single attempt, no automatic retry, `thinkingLevel: "minimal"`) and `createRerankStep` in [rerank.step.ts](../../web/src/server/modules/chat/rag/steps/rerank.step.ts), wired into `defaultSteps`, `bilingualSteps`, and `eval/runner.ts` (toggleable via `--no-rerank`). Keep each chunk's original cosine `score` and `ctx.vectorMatches` untouched so relevance gating stays unchanged.

Live measurements on the 5,374-chunk corpus (`AI_CHAT_MODEL=google:gemini-3.5-flash-lite`, `AI_CHAT_FALLBACK_MODEL` unset; details in [eval/benchmarks/rerank.md](../../eval/benchmarks/rerank.md)):

- **TC1 (10 consecutive live runs of `"What is the club email address?"`):** `10/10` answered with `fintechclub.sgs@rmit.edu.vn` (`10/10` ranked first; vs `0/1` `not_available` with `--no-rerank`), mean rerank latency `550 ms` (`median 444 ms`).
- **TC3 (52 questions: 40 tuning + 2 EN/VI email + 10 no-answer):** correct citations improved from `71.4%` (`30/42`) to `90.5%` (`38/42`, `+19.0 pp`; `30/40` to `36/40` on `T01` to `T40`), `Recall@1` from `19.0%` to `35.7%`, `Recall@6` from `71.4%` to `92.9%`, `MRR` from `0.367` to `0.563`, `Correct answers` from `0/3` to `2/2`, false fallbacks dropped from `3` to `0`, and `Correct fallbacks` held at `8/10` (`80.0%`). Mean total latency increased by `+681 ms/question` (`930 ms` to `1,611 ms`; median `+541 ms`, `747 ms` to `1,288 ms`), keeping added latency below the 1,000 ms budget.
- **Estimated cost:** ~\$0.00173 per reranked query at Gemini 3.5 Flash-Lite rates (\$0.30 / 1M input tokens, \$2.50 / 1M output tokens for ~5,618 input and ~18 output tokens).

## Consequences

- **Easier:** Queries whose factual answer sits among generic templates or beyond rank 20 in dense vector results now reach the generator's 6-chunk prompt accurately, while malformed JSON, provider outages, or timeouts above 3,000 ms degrade safely to RRF top 6.
- **Harder / Trade-offs:** Adds ~550 to 680 ms mean latency and ~\$0.0017 per above-threshold query with more than 6 candidates. Production rollout remains paired with monitoring rerank fallback rate (`chat.rerank_fallback`) and end-to-end duration.
- **Check later:** Project Leader approval and independent validation of the [combined bilingual and rerank results](../../eval/benchmarks/keyword-ranking.md).
