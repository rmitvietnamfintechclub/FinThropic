# When should search rewrite a question?

**Decision for the next evaluation, 15 December 2026.** Keep production search unchanged. Test a bilingual baseline first, then selectively rewrite follow-ups and weak matches. Give the original question 51% of the fusion weight. With this policy, 296 of 336 prompts returned a reference passage in the top five, up from 286. The ten additional hits covered eight intents. The policy kept every baseline hit in this sample and skipped 274 rewrites.

The 45% alternative gave 298 prompts a top-five hit, two more than the 51% policy at the same call count. We chose 51% because all three generated inputs can repeat the **same mistaken interpretation**. In one trial, the rewriter read Vietnamese shorthand for “how much” as “billions”. Giving the original vector more weight than all generated lists combined limits their influence. It cannot guarantee the right meaning or keep the original result first. The two-hit tradeoff is a preference to validate.

## What changed the decision

### 1. Test the SQL ranking before adding a model

We searched 690 files (9,908 chunks, 8,717 distinct passages) with 60 general questions in English, Vietnamese and Vietnamese without accents. Each column below uses the same **180 prompts**. A hit means a reference passage or equivalent copy appeared in the first five. MRR@6 averages the reciprocal of the first correct rank, counting misses beyond six as zero. A correct first result earns 1, a second earns 0.5.

| Search method | Keyword hits | With Gemini, hits | With Gemini, MRR@6 |
| --- | ---: | ---: | ---: |
| Current `ts_rank_cd` 0 | 22 | 132 | 0.508 |
| `ts_rank_cd` 1 | 22 | 133 | 0.507 |
| `ts_rank_cd` 5 | 22 | 129 | 0.483 |
| `ts_rank` 0 | 45 | 139 | 0.561 |
| `ts_rank` 1 | 41 | 140 | 0.514 |
| Original Gemini vector alone | — | 144 | 0.661 |

Here hybrid means PostgreSQL full-text search plus Gemini, fused with equal weights and reciprocal rank constant 60. The current mix displaced 15 vector hits and recovered only three. For 14 of the 15 affected prompts, the reference passage was absent from the top 20 keyword results. A passage ranked twentieth on both lists can outrank the first result on one list alone. Switching SQL rankers improved recall on this sample, but even the best hybrid had four fewer top-five hits than Gemini alone.

The [offline SQL runner](../../web/src/server/eval/README.md#compare-keyword-ranking-after-deduplication-302) covers the five SQL choices. This separate exploratory replay used its evaluation code at `d5396b4`, the duplicate-removal migrations in PGlite and cached `gemini-embedding-001` vectors at 768 dimensions. It used exact cosine with the best copy per passage from 100 candidates. The official 40 tuning and 20 hold-out questions remain separate. [ADR 0024](../../docs/adr/0024-vietnamese-keyword-search.md) still applies and #302 stays open.

### 2. Give keywords a smaller, bilingual role

On the same 180 prompts, adding title and section BM25 to Gemini with equal weights found 142 hits. Trigram matching plus Gemini found 140. A multilingual MiniLM reranker on the first ten current hybrid results found 127 and added a median 418 ms. Translating Vietnamese queries to English for BM25 found 145 with Gemini, but only 81 first-place hits versus Gemini's 100.

We then pinned Gemini's first result, gave the vector list 70% of the weight and reduced the fusion constant to 20. Among Vietnamese prompts, changing the English share of the remaining 30% gave these totals across all 180 prompts. English prompts used a single English keyword list throughout.

| English share of keyword weight | 0% | 50% | 75% | 100% |
| --- | ---: | ---: | ---: | ---: |
| Top-five hits | 149 | 151 | **154** | 152 |

An estimated 454 files were mostly English, 125 mostly Vietnamese, 95 mixed and 16 unclear. Keeping both languages helped a little. The 75% share beat translation alone by only two hits. Selecting the weights on five topics and testing on the sixth in rotation yielded 153/180. With the same split, allowing the original leader to move within six cut first-place hits from 100 to 87 without improving top-five hits.

This **bilingual baseline** uses local OPUS-MT on the query only. The benchmark supplied the language tag. BM25 searched titles, sections and passage text with `k1=1.2` and `b=0.75`. English search folded accents. The original-language list preserved accents when present. This was an in-memory experiment. Live access filtering, index maintenance and automatic language detection still need testing.

### 3. Pay for a rewrite only when it helps

We added 60 English typo variants, 60 mixed Vietnamese-English prompts, 12 simulated follow-ups and 24 social lookups. The **336 prompts represent 68 intents**, including eight social intents in three forms. Two typo variants changed punctuation only. All variants shared the same cached outputs. Calls below are the number each strategy would request.

| Strategy | First | Top five | MRR@6 | Gained / lost vs bilingual | Rewrite calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gemini alone | 198 | 273 | 0.685 | 0 / 13 | 0 |
| Bilingual baseline | 198 | 286 | 0.696 | 0 / 0 | 0 |
| Always, 65/15/15/5 | 211 | 289 | 0.727 | 8 / 5 | 336 |
| Always, 55/20/18/7 | 209 | 291 | 0.725 | 11 / 6 | 336 |
| Always, 51/29/15/5 | 211 | 295 | 0.732 | 15 / 6 | 336 |
| Always, 45/30/18/7 | 211 | 298 | 0.738 | 18 / 6 | 336 |
| Adaptive weights | 208 | 295 | 0.730 | 15 / 6 | 336 |
| Follow-ups only, 45/30/18/7 | 200 | 290 | 0.706 | 4 / 0 | 12 |
| Selective, 45/30/18/7 | 215 | 298 | 0.744 | 12 / 0 | 62 |
| **Selective, 51/29/15/5** | **212** | **296** | **0.735** | **10 / 0** | **62** |

1. Embed the original wording immediately. Request a rewrite if the prompt has prior context in this test or the best original cosine is below 0.70. A known follow-up can start both calls together. Otherwise the cosine decision waits for retrieval.
2. Gemini 3.1 Flash-Lite received the prompt and at most one previous turn, without references or answers. It returned a standalone English question plus English and Vietnamese keywords. Embed the standalone question separately. Use the bilingual baseline for skipped rewrites or flagged changes to identifiers, numbers or units. One of the 62 triggered rewrites was flagged.
3. Take up to 20 hits per list. Sum `weight / (20 + one-based rank)` for each passage across the original vector, rewritten vector, English BM25 and Vietnamese BM25 lists, in that order. Keep the original vector leader within six on the rewritten path.

**Why 0.70?** At 51% original weight, 0.675 needed 38 rewrites for 295 hits. The extra 24 calls at 0.70 bought one more hit. Raising it to 0.725 used 140 calls and lost one baseline hit for 295 total. At 0.75 we got 298 hits with 223 calls and two losses. We preferred the highest recall among these thresholds with zero observed losses. A separate slang and punctuation rule reached 299 with 158 calls at 45%, but the typo generator itself appended double question marks. That shortcut may disappear in real use.

## Where the gains came from

| Top-five hits | English | Vietnamese | Unaccented | Typos | Mixed | Follow-ups | Social |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Prompts | 60 | 60 | 60 | 60 | 60 | 12 | 24 |
| Bilingual baseline | 57 | 53 | 44 | 52 | 51 | 5 | 24 |
| Selective 51% | 57 | 53 | 47 | 53 | 53 | 9 | 24 |

The [chat service](../../web/src/server/modules/chat/services/chat.service.ts) supplies empty history at this revision. Four of the ten gains relied on simulated history. In an overlapping Member simulation, filtering before retrieval left 272 files and 4,175 distinct passages. The baseline found 203/232. Selective 51% found 206/232 using 45 rewrites. This did not exercise live permissions.

**Cost and delay.** One shared run generated 336 rewrites and 425 new query embeddings for an estimated $0.045, excluding prior corpus work. Based on recorded token counts, generation alone would cost about $0.0081 for the 62 requests versus $0.0437 for all 336 at the [rates used for the run](https://ai.google.dev/gemini-api/docs/pricing). Median / p95 were 844 / 1,235 ms for rewriting and 325 / 426 ms for 16 single embeddings. These are separate component timings. Actual chat latency and billing may differ.

**Before rollout**, repeat on independent questions with real language routing, ambiguous follow-ups and unanswerable prompts. Measure answer correctness, citations, fallback behavior and end-to-end latency. General references came from only 18 documents. Alternative correct passages can count as misses. Selecting among many settings on the same questions makes these estimates optimistic.

## Reading the [full matrix](bilingual-retrieval.csv)

The CSV covers 26 policies in each scope. The four weights are percentages in original vector / rewritten vector / English keyword / original-language or generated Vietnamese keyword order. The last seven columns count top-five hits in the order above. Member denominators are 40 each for the first five groups, eight follow-ups and 24 social prompts. The gained and lost columns compare with the pinned bilingual baseline. Costs overlap across rows. Only aggregate results are shared.

- `local` uses English translation and original wording for Vietnamese, combining the two keyword weights on English prompts. `generated` uses both generated keyword lists. `pin_first` controls whether the original leader stays first on the active path. Skipped selective requests use the pinned bilingual baseline.
- `weak` means cosine below 0.70. The slang rule also checks repeated question marks. The `terms` guard uses the baseline on suspected changes. The `numbers` guard substitutes baseline lists and weights if the set of numbers changes, retaining the active pin setting.
- Adaptive weights use 45/30/18/7 for history or weak matches, otherwise 65/15/15/5 for cosine at least 0.80 or agreement between query vectors below 0.70, and 55/20/18/7 elsewhere.
