# 0040 Keep the original question in bilingual retrieval

Status: proposed
Date: 2026-12-16

## Context

The [offline experiment](../../eval/benchmarks/bilingual-retrieval.md) found that an equal vote for keyword search could displace good vector results. An unaccented Vietnamese post lookup ranked fourth by cosine and seventh after merging, outside the six passages sent to chat. Rewriting every question costs an extra call and can change the meaning of an abbreviation or an amount.

## Decision

Use bilingual retrieval by default for both streaming and non-streaming chat. Both paths retain [reranking](0041-rerank.md). In the [combined benchmark](../../eval/benchmarks/keyword-ranking.md), bilingual retrieval found a reference in the six passages for 52/60 questions versus 49/60 with hybrid. We prioritize that coverage despite lower first-place recall and slower follow-ups. Setting `CHAT_BILINGUAL_SEARCH=false` restores hybrid search (ADR 0024) and its refusal retry (ADR 0037). The separate `CHAT_API_ENABLED` gate remains off by default.

1. Embed the exact question. For an existing conversation, check ownership first and load up to three recent conversation turns using the caller's token. Use it as quoted context, never as a source. Nonempty history triggers one rewrite alongside the original embedding. A first question needs a nonempty vector result with top cosine below 0.70 to trigger a rewrite.
2. Ask Gemini 3.1 Flash-Lite once for an English retrieval question and English and Vietnamese keywords. Allow 256 output tokens and five seconds. Reject malformed output and suspicious changes to numbers, identifiers or units. This heuristic cannot guarantee semantic equivalence. Skip the extra embedding for unchanged wording. The optional rewrite and extra embedding each have one attempt. The original embedding and answer retain gateway retry rules.
3. Sum weight divided by 20 plus the one-based rank, i.e. `weight / (20 + rank)`, for each distinct passage per list. Take up to 30 per vector search and 20 per BM25 list. Give the original vector 51%, the second vector 29%, English BM25 15% and Vietnamese BM25 5%. Keep the original vector leader in the first six before reranking. If all fused candidates fall below 0.50 and the rewritten vector leader reaches 0.50, include it in place of the lowest-ranked passage other than the original leader. With 45% original weight the experiment gained two more top-five hits, but a mistaken rewrite could then get a majority across the three generated lists.
4. For strong first questions, rejected rewrites and optional search failures, pin the original leader first and give the original vector 70%. English BM25 gets 30% for English or 22.5% for Vietnamese, with the remaining 7.5% going to the original Vietnamese wording. If lexical search fails, keep the original vectors. Never run a second rewrite on refusal. The 0.50 answer threshold uses cosine alone. Answer the original question and keep the existing citation and streaming checks.

## Deployment and costs

By default Vietnamese keyword translation uses a small in-process glossary of club terms. It costs no AI call. To use an approved private OPUS-MT Vietnamese-to-English service, set both `OPUS_MT_URL` (HTTPS) and `OPUS_MT_TOKEN` (bearer token). Only the current Vietnamese question goes to this processor. It accepts JSON `{"inputs":"..."}` and returns `[{"translation_text":"..."}]`. Redirects are disabled. Invalid responses and timeouts after 1.2 seconds use the glossary. No model weights ship in the web bundle.

The new SQL function runs with invoker permissions. It computes both BM25 lists over visible ready passages, selecting the same lowest readable chunk ID per hash as vector search. It uses title, section and text, k1 of 1.2 and b of 0.75. To avoid another stored index it shortlists on existing full-text data and metadata, uses UTF-8 byte length as a length proxy and limits each query to 24 distinct terms of up to 128 characters. These choices, real language detection and the glossary can change results from the in-memory experiment. No service key, re-embedding or backfill is needed.

For each request, build one full-text query and one heading pattern. Test the title once per ready document and each distinct section once. Only read and process the full passage text for matching canonical IDs. Both ranking lists can use the accent-free text. Keep a second copy only for accent-sensitive Vietnamese searches and normalize decomposed accents there. A trial that capped the shortlist at 512 passages was faster but displaced top results, so the query keeps all matches.

Before deploying with the flag unset or true, apply [the BM25 migration](../../supabase/migrations/20261216081507_bilingual_bm25.sql) and verify live role isolation. Check independent evaluation results, citations, refusals, latency and provider spend before rollout. The per-request bounds do not impose an account-wide dollar cap. Roll back by setting `CHAT_BILINGUAL_SEARCH=false` and redeploying. Removing the variable enables bilingual retrieval. The unused RPC remains until a forward migration removes it.
