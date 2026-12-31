# 0049 Fit the answer to the asker's role and situation

Status: accepted, prompt wording replaced by [0050](0050-shorter-answer-prompt.md)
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
- In the `answer-v7` run, the whom-to-ask sentence followed four answers with no real disagreement (two events, a plan
  and its later minutes, one rule in two units, two invoices), two answers left out the one document that disagreed with
  the rest, and one answer listed bill lines without the bill's total.

## Decision
Prompt `answer-v8` (`answer-v7` was measured on 30 December 2026 and changed before release):

- Rule 9: a fact question gets the fact in one or two sentences; a how-to question gets the steps in order, each with its
  deadline, form and contact when the passages name them; an asker who describes their situation gets an answer for it.
  No step, deadline or form beyond the passages.
- Rule 5 answers a question that names a document, training, department, event or year from the passages that match
  it, then sorts what the passages give into three kinds. Separate things (different events, invoices, letters,
  sponsors or departments) are listed apart, or the one the question names is given. One thing that changed or was
  written twice (a plan and the later minutes of the same event, or one value in two units) gets the later record or
  the value once. A disagreement (two documents, or two versions of one rule, with different values for the same item)
  lists every value, even one that a single passage gives against several that agree; a value in a slide, table,
  timeline or calendar counts as much as one in a sentence. Only a disagreement ends with one sentence on whom to ask:
  the club's EBMB for a member; Student Life for a university rule, or the board itself for a club matter, when the
  board asks.
- Rule 10 gives a money question the total the bill states, and for some lines of a bill those lines, their sum and the
  stated total. It comes before the short-answer limit of rule 9.
- Rule 4 names a gap only for a part of the question that no passage answers.
- Rule 8 names the asker's role, taken from the server-side access level, never from the question.

## Consequences
- Two system prompts instead of one; the eval asks each question with its own role, so both are measured.
- Answers to how-to questions get longer, so the answer step costs a little more.
- The year rule says the date attribute dates the whole document, so a letter inside it keeps only the year it shows.
- Not measured yet: it needs a paid run.
