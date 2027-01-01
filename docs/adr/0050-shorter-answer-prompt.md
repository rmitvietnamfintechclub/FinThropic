# 0050 Shorter answer prompt with sections and examples

Status: accepted, prompt wording replaced by [0051](0051-measured-answer-prompt.md)
Date: 2026-12-31 Decided by: Quoc Khanh

Replaces the prompt wording of [0049](0049-answer-for-the-asker.md). Its behaviour, 12 passages and asker roles stay.

## Context

`answer-v8` has ten numbered rules in about 920 words. One rule covers matching passages, separate things, later records, disagreements, years and split tables, so it is hard to read and to change.

OpenAI's [prompt guidance](https://developers.openai.com/api/docs/guides/prompt-guidance-gpt-5p6) advises short sections and removing repeated rules. It was written for GPT-5.6; no page for `gpt-6-luna` was found. Anthropic's [context engineering guide](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) and Google's [prompt design guide](https://ai.google.dev/gemini-api/docs/prompting-strategies) advise a few examples over a list of edge cases.

## Options

- Keep `answer-v8`: measured, but long.
- `answer-v11`: about half the rule text, in sections, with three made-up examples.
- Go back to `answer-v1`: four rules, none for disagreements, how-to questions or partly answered questions.

## Decision

Use `answer-v11`. `answer-v9` and `answer-v10` were experiments that were not released.

## Consequences

- Fewer input tokens for each answer, and each behaviour is in one section.
- **Not measured before release.** The results in 0049 belong to `answer-v8`. The Project Leader tests it by hand on the live site.
- Some wording that `answer-v8` added after failed questions is shorter now. Check disagreements, plans against reports, and needless "the documents do not say" sentences first.
- To go back, revert the pull request of this ADR.
