# 0051 Name the club in the answer prompt and measure it

Status: proposed
Date: 2027-01-01   Decided by:

Replaces the prompt wording of [0050](0050-shorter-answer-prompt.md). The behaviour, 12 passages and asker roles of 0047 to 0049 stay.

## Context
`answer-v11` was released without a model run. Like `answer-v8`, it calls us "a student fintech club" and never names us.
Both also send a date note that says to answer from the most recent date first, while the rules say to give every value.

## Options
Measured on `gpt-6-luna` at medium effort, 12 passages per question. 150 invented questions: 110 for tuning (two answers
each) and 40 held back (three answers each). 26 more test club shorthand and facts that no passage gives (three each).

| Prompt | Tuning | Held back | Club questions |
| --- | --- | --- | --- |
| `answer-v8` | 192/220 | 94/120 | 76/78 |
| `answer-v11` | 169/220 | 96/120 | 73/78 |
| `answer-v11` without the date note | 185/220 | not run | not complete |
| `answer-v11` without the date note, with the glossary | 183/220 | not run | not complete |
| Draft A: new wording, no club name | 213/220 | 111/120 | 74/78 |
| **`answer-v12`: draft A with the club's name and a glossary** | **211/220** | **107/120** | **76/78** |

An earlier glossary listed who sits on the board. Asked for the positions, the model gave that list in 3 of 3 answers, and in 2
it cited a passage that does not contain it. Stronger warnings did not stop it.

## Decision
- Prompt `answer-v12`. No date note. Passages come first and the question last, in tags.
- The glossary explains names only. Facts members should get as an answer go into an indexed document (#468), where they can be cited.

## Consequences
- On the held-back questions it passes 9.2 points more than `answer-v11` (95% interval 0.8 to 19.3). The tuning
  score is higher partly because we read those failures while writing.
- The club's name and glossary do not raise the score: draft A passed 4 more of 120 general answers. That is 0.3 points over the
  limit of 3 we had set. We keep them so the assistant knows which club it serves.
- The system prompt is 768 tokens; `answer-v11` has 729 and `answer-v8` 1,121.
- The answer language depends on `questionLanguage`, which read 1 of the 150 questions wrong ("coc hall c nhiu z").
- Known failures: it can call 120 km and 75 miles a conflict, and it can name a gap in its own words instead of the exact fallback.
- Not measured: the real club questions, the API itself (the runs went through the Codex CLI, which adds its own text) and
  Gemini Flash-Lite, the default in the code.
