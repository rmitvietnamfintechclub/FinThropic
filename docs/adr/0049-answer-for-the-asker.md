# 0049 Fit the answer to the asker's role and situation

Status: proposed
Date: 2026-12-30   Decided by:

Builds on [0047](0047-answer-context.md).

## Context
A run of 100 questions on documents drawn at random (30 December 2026) found the right passage for 96 of them, yet some
answers were weaker than the passages allowed:

- A how-to question got one line such as "send the form to the officer", without the order, deadline or contact the passages gave.
- Answers listed every disagreeing document but did not tell the asker who decides which one applies.
- One answer said a deadline was missing although the top passage gave it: one document held letters from 2024 and 2026,
  and the model gave the 2026 year to a passage that showed none.
- Several answers added a sentence on what the documents do not say when no part of the question was missing.

## Decision
Prompt `answer-v7`:

- Rule 9: a fact question gets the fact in one or two sentences; a how-to question gets the steps in order, each with its
  deadline, form and contact when the passages name them; an asker who describes their situation gets an answer for it.
  No step, deadline or form beyond the passages.
- Rule 5 ends a list of disagreeing values for the same item with one sentence on whom to ask: the club's EBMB for a
  member; Student Life for a university rule, or the board itself for a club matter, when the board asks. Separate events,
  invoices, letters or sponsors are listed as items, not as a disagreement, so the sentence does not follow them.
- Rule 4 names a gap only for a part of the question that no passage answers.
- Rule 8 names the asker's role, taken from the server-side access level, never from the question.

## Consequences
- Two system prompts instead of one; the eval asks each question with its own role, so both are measured.
- Answers to how-to questions get longer, so the answer step costs a little more.
- The year rule says the date attribute dates the whole document, so a letter inside it keeps only the year it shows.
- Not measured yet: it needs a paid run.
