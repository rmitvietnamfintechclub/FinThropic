# 0044 The rewrite and rerank steps can use their own model

Status: accepted
Date: 2026-12-29 Decided by: Project Leader

## Context

A question calls a model up to four times: embed, rewrite (only when it helps), rerank and answer. ADR 0018 lets the
answer run on an OpenAI-compatible provider, but the rewrite and rerank models were constants on Google. On 24 Dec 2026
the Gemini credit ran out (HTTP 402) and every question failed.

Rerank reads the most tokens: about 5,618 in and 18 out per question (ADR 0041), against 2,009 in and 108 out for the
answer (ADR 0029). Keeping it on Gemini leaves most of the cost there even when another provider writes the answers.

## Options

- **(a) Keep the constants:** no change, but only the answer can move.
- **(b) One variable for every step except the embedding:** fewer variables, but a weak reranker could not be changed
  without changing the answers too.
- **(c) One variable per step:** each step can be measured and changed on its own.

## Decision

Option (c). `AI_REWRITE_MODEL` (default `google:gemini-3.1-flash-lite`) and `AI_RERANK_MODEL` (default
`google:gemini-3.5-flash-lite`) take the same `provider:model` strings as `AI_CHAT_MODEL`. The defaults are the models
used before, so nothing changes until a variable is set.

- **Embeddings stay on Gemini** (ADR 0014, ADR 0018): vectors from two models do not compare.
- **Short steps ask for no reasoning:** both have 3 to 5 seconds and a small output limit, and reasoning tokens count
  against that limit. On `openai-compatible:` they send `reasoning_effort: "none"` and no temperature, so choose a model
  that accepts `none`.
- **Answer reasoning is optional:** `AI_CHAT_REASONING_EFFORT` (`none`, `low`, `medium`, `high`) is sent with the answer
  on `openai-compatible:` only. Unset, the provider's default applies.
- **OpenAI's token limit:** for `api.openai.com` the gateway sends `max_completion_tokens`, because OpenAI deprecates
  `max_tokens` and some reasoning models reject it. Other compatible servers still get `max_tokens`.

## Consequences

- If the rewrite or rerank call fails, the question is still answered from the original question and the merged order
  (ADR 0040, ADR 0041). If the embedding fails, there is still no answer, so Gemini needs credit in every setup.
- An evaluation result file names the rewrite and rerank models too.
- The data rule of ADR 0018 still applies: `OPENAI_COMPATIBLE_*` stays out of Vercel until the provider is approved.
- Open: no OpenAI model has been measured on our questions. Run the tuning and hold-out sets before using one on the
  live site.

Sources (read 29 Dec 2026): [OpenAI Chat Completions reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create),
[OpenAI reasoning guide](https://developers.openai.com/api/docs/guides/reasoning).
