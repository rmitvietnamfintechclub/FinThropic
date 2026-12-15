# 0034 Duplicate chunks across files

Status: proposed
Date: 2026-12-08   Proposed by: Trong Giap (Backend 2), #149

## Context
Two different files can hold the same passage: a rule book as `.docx` and as PDF, two decks of one
series, the same guideline downloaded twice under new names. The file hash of PBI-008.3 does not
see this, because the files differ byte for byte. Search then returns the same text twice, the
second copy takes a top slot from a different passage, and the citation list repeats itself.

How much: on the club corpus (5,374 chunks, 418 documents, `eval/benchmarks/top-k.md`), there are
791 extra exact-duplicate chunks in 355 groups, and 348 of those groups span different files. The
top-K benchmark (ADR 0029) found that duplicate rule-book copies push distinct passages down to
slots 7 to 20. The public fixtures hold none (0 duplicates among the 14 chunks of their 5 readable
files), so the tests build their own.

The catch: copies of one passage can sit in files of different levels (a Member copy and an EBMB
copy) and can be deleted or reclassified one file at a time.

## Options
1. Keep every row as it is. Nothing changes; the duplicates keep filling the top slots.
2. Keep one row and record every source file and page on it (the issue's first guess). The citation
   can list every file, but one row then belongs to several documents: its level is no longer the
   level of one document, so Row Level Security, delete (#132) and reclassify (#133) need a new
   rule for shared rows, and the cascade from `documents` no longer works.
3. Skip the second copy at indexing and cite only the first file. Deleting the first file then
   deletes the passage although the second file still holds it, and a Member loses it if the first
   copy is EBMB.
4. Keep every row, add a `text_hash` to each, and let search keep one copy per hash. Each file still
   owns its rows, so delete, reclassify and Row Level Security do not change. The read rule applies
   before the copy is chosen, so the copy kept is always one the reader may open.

## Decision
Option 4.
- The worker computes `text_hash` in a new step after chunking (`ingest/steps/dedupe.py`): the hex
  SHA-256 of the chunk's citation text after Unicode NFC, every run of whitespace as one space, and
  trimming. Letter case is kept. The enriched text is not hashed: it holds the document title, which
  differs between files.
- `chunks.text_hash` (migration `20261208113000_chunk_text_hash.sql`) has an index. Existing rows are
  backfilled with `public.chunk_text_hash()`, the same rule in SQL; a pgTAP test checks that the SQL
  and Python hashes agree. `replace_document_chunks` writes it.
- `search_chunks_vector` and `search_chunks_keyword` take `5 x match_count` candidates (at most 250),
  merge the rows of each `text_hash` into one, then return the top `match_count`. The passage keeps
  its best copy's score, and both functions return the same row for it: the copy with the lowest id
  among every ready copy the reader may open. The vector copy that is nearest depends on the
  document title in the embedding, while keyword copies tie, so letting each search keep its own
  best copy would hand RRF two `chunkId`s for one passage, and the duplicate would come back.
  Arguments and columns do not change, so the chat pipeline, RRF and the generated types do not
  change. A row without a hash is never merged with another.
- What a citation shows when two files hold the same page: that lowest-id copy the reader may open,
  with its own file name and location. The other copies are not listed.

## Consequences
- A duplicate no longer takes a top slot, so `match_count` counts distinct passages. ADR 0026 and
  ADR 0029 asked to re-run their benchmarks after this change (#302, and K = 6 versus K = 10).
- The citation names one file. Listing every file that holds the passage would need a second query
  per answer and a change to the citation contract; left as a follow-up if members ask for it.
- Only exact copies after normalisation are merged. Near duplicates (one changed word, a different
  page break) stay separate; finding them would need a similarity threshold, tested on the eval set.
- The candidate pool grows from `match_count` to `5 x match_count` rows before the merge. Search is
  exact today (ADR 0028), so the cost is the extra rows sorted, not a different plan. If more than
  four copies of many passages fill the pool, fewer than `match_count` rows come back.
- The PGlite evaluation (`web/src/server/eval/sqlSearch.ts`) still applies the keyword migrations up
  to 0013 and its vector search is in TypeScript, so it does not merge copies yet. Before #302
  re-runs the benchmarks, the eval needs `text_hash` on its chunks and the same merge.
- To measure the effect on the tuning set (duplicates in the top 5 before and after, no source lost
  from a citation), someone with `fixtures/private/eval/` runs the eval before and after this
  change; the numbers go in `eval/benchmarks/` and this ADR moves to accepted.
