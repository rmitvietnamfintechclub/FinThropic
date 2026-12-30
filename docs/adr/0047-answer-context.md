# 0047 Give the answer step 12 passages, and make it say what is missing or disputed

Status: proposed
Date: 2026-12-30   Decided by:

Changes [0029](0029-top-k.md) (6 passages) for the path with a reranker. Without one the limit stays 6.

## Context
A run of 52 club questions (43 with an answer in the documents) on 30 December 2026 showed four faults in the AI steps:

- The right passage was found but missing from the 6 passages given to the model in 5 of 43 questions.
- 2 questions were refused although the right passage was given.
- 6 of 6 questions with disagreeing documents were answered with one side only.
- 1 rerank call passed the 3 second limit, and that question lost its passage. 7 calls returned an empty list, which the
  code logged as a failure although it is the correct reply when no passage fits.

A streamed answer also had no second attempt when the provider failed before the first word, while the non-streamed one had.

## Options for the number of passages
The run was replayed without AI calls: stored question vectors, the recorded rerank picks, then the search order.

| Passages | Questions with the right passage | Mean characters |
| --- | --- | --- |
| 6 | 37/43 | 5,410 |
| 8 | 38/43 | 7,109 |
| 10 | 39/43 | 8,914 |
| **12** | **40/43** | **10,823** |
| 30 | 40/43 | 26,071 |

Merging near-identical passages (80% of the words, same numbers) lost one question at 12 and helped none, so it is left out.

## Decision
- `RERANKED_CONTEXT_LIMIT = 12`: the reranker still picks up to 6, the search order fills the rest.
- Rerank limit of 5 seconds instead of 3. An empty ranking is logged as `none`.
- A streamed answer gets one more attempt after a timeout, a network error, a 429 or a 5xx, only while nothing was sent.
- Prompt `answer-v5`: answer the supported part and name the missing one; never pick silently between documents.

## Consequences
- The answer prompt grows by about 1,600 tokens a question. The rerank prompt, the largest cost, does not change.
- The replay skips the question rewrite, so it finds 1 question less at 6 than the real run (37 instead of 38).
- Whether the answers improve is not measured yet: it needs a paid run on the same questions.
