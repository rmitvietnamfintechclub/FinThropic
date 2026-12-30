# 0048 Read a short question as one about the club, and let its rewrite lead the search

Status: proposed
Date: 2026-12-30 Decided by:

Adds to [0040](0040-bilingual-retrieval.md) and [0047](0047-answer-context.md).

## Context

A run of 83 questions on 30 December 2026 asked 15 facts in 3 wordings each. 11 of 15 got the same answer in every
wording. Two of the four failures were short questions without an owner, such as "email ?":

- The search prompt told the model to keep ambiguous terms, so the club was never named in the search.
- The question's own vector weighs 51 and the rewrite 29. With a correct rewrite, the passage still missed the first 12.
- The reranker and the answer step saw only the short question.

In 2 of 6 questions with disagreeing documents, the answer left out one value that was in its passages, and one answer
called a document older without a date for it.

## Decision

- The search prompt names the club when the question and the conversation do not say who or what is meant. Questions on
  finance or technology topics stay as asked.
- For a question of up to 3 words the weights are 29 for the original vector and 51 for the rewrite.
- When any rewrite came back, the original vector's first hit stays within the first 11 passages.
- The reranker sees the search wording next to the question. The answer step still gets the question as typed.
- Prompt `answer-v6` (replaced by `answer-v8`, ADR 0049): read a question without an owner as one about this club, give every different value, and call a
  document older or newer only when a date shows it.

## Evidence

Offline replay with stored vectors and hand-written rewrites, so it shows what a correct rewrite gives, not how often the
model writes one. For the email it is a stored Vietnamese wording that names the club. Position of the first passage with the answer among the 30 candidates of the reranker:

| Short question about | 51 / 29 | 29 / 51 |
| -------------------- | ------- | ------- |
| The club's email     | 16      | 4       |
| Sharing profit       | 12      | 3       |
| Booking a room       | 17      | 12      |

The limit is 3 words because Vietnamese writes each syllable apart: "Khi nào nộp ngân sách?" has 5 and is a full question.
The profit question (5 words) keeps 51 / 29, where its passage is already among the 12.

## Consequences

- No extra AI call: these questions were already rewritten. The prompts grow by about 200 tokens in total.
- A short question on a study topic could be read as one about the club. The prompt excludes finance and technology.
- Measured on 30 December 2026 with `answer-v8` on 140 questions: ADR 0049.
- Two failures stay: documents that give different lists for one report, and one that names two filming procedures.
