# 0045 The current version answers, older ones only when asked for

Status: proposed
Date: 2026-12-29

## Context

A 2024 and a 2025 guideline are different files that can disagree, and both give a valid citation. `documents` has had
`academic_year`, `effective_date`, `supersedes_id` and `is_current` since `0002`, and the upload screen lets an Admin say
which file a new one replaces, but nothing used them: search returned both (#135).

## Options

- **(a) Hide older versions for good:** simplest, but "what did the 2024 guideline say?" can no longer be answered.
- **(b) Current only, older ones when the question asks for them:** needs a rule for when a question asks.
- **(c) Always search every version, with a date label:** older passages take places among the six the model reads, and
  the model has to choose every time.

## Decision

Option (b), as #135 recommends.

- **When a version is replaced:** a database trigger sets the older one `is_current = false` when the new one becomes
  `ready`, not at upload. While the new file is indexed, or if that fails, the older one still answers. It is never
  deleted, and it is current again if the new one is deleted.
- **When older versions are searched:** the question, or the member's question just before it, names a year from 2000 to
  2049 or an older version ("previous version", "last year", "quy định cũ", "trước đây"). The word "before" alone does
  not count, because "a week before the event" is common. The rule is in `rag/versions.ts` and costs no model call.
- **What people see:** the citation label ends with the document's effective date, or its academic year, for example
  "page 3, version 2025-10-01". The model gets the same date with each passage and is told to use the year the question
  names, else the most recent one.
- **Access does not change:** Row Level Security still decides what a person may read, and an old citation still opens.

## Consequences

- Nothing changes for a document with no date and no replacement, which is every document indexed from Drive today: that
  job sets neither. Two Drive versions of one guideline still both answer until an Admin uploads the new one as a
  replacement.
- If the new version is at EBMB level and the older one was at Member level, Members get neither.
- The date reaches the model only when a passage has one, so other prompts are unchanged. Run the evaluation with dated
  documents before relying on the wording.
- The offline evaluation applies the earlier search migrations. Its documents are all current, so the ranking is the
  same.
