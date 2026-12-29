# 0046 Answer telemetry without text

Status: proposed
Date: 2026-12-30   Decided by:

## Context
When an answer is wrong or slow, nothing saved says which step caused it. ADR 0008 planned monitoring columns on
`messages`, but the app never writes them, and a question that fails has no `messages` row at all. The club's documents
hold personal data, so the numbers must not become a second copy of it.

## Options
1. Fill the columns on `messages`. No new table, but no failed questions, no numbers per step or per AI call, and the
   numbers sit beside the question and the answer.
2. Log lines on Vercel. No migration, but short retention, no link between steps, and one careless field leaks text.
3. A third-party tracing service. Rich views, but prompts and passages leave our systems by default.
4. Two tables that can hold only ids, numbers and code names.

## Decision
Option 4, `answer_telemetry` and `answer_telemetry_calls`, off unless `CHAT_TELEMETRY_ENABLED` is `true`.

- **No text by construction.** Ids are `uuid`, measures are numbers, and each text column has a check that only a code
  name passes. `save_answer_telemetry` drops any key that is not a column. No user id, name, email, question, answer,
  passage, document name or error message.
- **Watched from outside.** `observeSteps` wraps the pipeline's steps and passes their results on untouched. The gateway
  reports model, status, time and tokens of each call. The steps and the prompt do not change.
- **Never costs an answer.** The save runs after the reply, with a 3 second limit. A failure is one log line with the
  error's class name.
- **Secret key.** The save is one more case of ADR 0036: a `security invoker` function that only `service_role` may run.
  It takes no user id because it stores none.
- **6 months**, as the privacy notice says for the numbers about each answer.

One request changes while it is on: OpenAI is asked to report the tokens of a streamed answer
(`stream_options.include_usage`).

## Consequences
- `request_id` also exists on `messages`, so someone with database access can still join a row to its conversation until
  that conversation is deleted. Afterwards the row points to nothing.
- A caller may choose their own request id (letters, digits and `-`, up to 64), as on `messages`.
- `cost_usd` is an estimate from `prices.constants.ts`, which must be updated when a price changes. A model without a
  price has no cost.
- The reranker returns an order, so `used_rerank_scores` are positions turned into scores, not a measure of relevance.
- The number of keyword matches before fusion is not saved.
- With `CHAT_BILINGUAL_SEARCH=false`, a question may be searched a second time inside the threshold or answer step. Its row
  then has `candidate_count` 0, because only the passages used from the second search are known, and that search's time is
  part of the answer or total time.
- The unused columns on `messages` stay until a later migration removes them.
