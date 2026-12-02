# 0019 Chunk size and overlap tuned to 300 tokens and 20 percent

Status: accepted
Date: 2026-12-02   Decided by: AI/RAG 3 (Minh Long), accepted by Quoc Khanh (2 Dec 2026)

## Context

`PBI-003.2` (#61, PR #208) introduced recursive, unit-bounded chunking with a draft `500`-token target (~`2,000`
characters at `CHARS_PER_TOKEN = 4`). `PBI-008.1` (#79, PR #253) extended the chunker to split inside document structure
units (PDF pages, DOCX heading sections, and 20-row spreadsheet blocks) with a `10%` within-unit overlap, and `#80`
(PR #254) added title/heading prefix enrichment on `embed_text`.

Club rulebooks and operational guidelines organize rules into compact numbered clauses (~150 to 350 tokens). Issue `#220`
tunes `CHUNK_TARGET_TOKENS` and `CHUNK_OVERLAP_RATIO` on the 40 tuning questions (`T01` to `T40`) plus 10 no-answer
questions (`N01` to `N10`) without ever touching the 20 hold-out questions (`PBI-012.2`).

## Method and prior numbers (PBI-003.2 and PBI-008.1)

- **Method:** structure-first recursive splitting (`\n\n`, `\n`, `. `, `" "`) strictly inside a single document unit (never
  crossing pages or heading sections), `estimate_tokens` via `CHARS_PER_TOKEN = 4`, trailing fragments under
  `MIN_CHUNK_TOKENS = 5` absorbed into the preceding piece, overlap added strictly within one unit, and title/heading
  context prefixed onto `embed_text`. Semantic chunking remains deferred because extra clustering cost did not
  consistently outperform fixed recursive splitting in prior literature (Qu et al., 2024, arXiv 2410.13070).
- **Prior structural measurements (before real club data existed):**
  - `PBI-003.2` (PR #208) reported no retrieval benchmark (no stored vectors, search path, or question set yet) and
    verified zero word loss on synthetic PDFs: 5-page deck (`5` chunks, `51` tokens each, `185/185` words), 80-line dense
    page (`2` chunks, `96` to `496` tokens, `372/372` words), and 300-sentence dense page (`5` chunks, `377` to `485`
    tokens, `1,500/1,500` words).
  - `PBI-008.1` (PR #253) verified within-section `10%` overlap (`500 + 50` tokens): `1,500` dense words became `1,629`
    chunked words across `500/545/546/546/360` estimated tokens with `0` words lost.

## Options

We evaluated all 5 required configurations on clean `main` (`commit 9bd590b`, including `#280` to `#285` and `#289`) over
the `472` downloaded supported EBMB files deduplicated by SHA-256 to `443` distinct files (`422` parseable, of which
`418` yield chunks and `4` produce `0` chunks, plus `21` skipped due to encryption, legacy Office formats, or missing
PDF text) across the `40` tuning and `10` no-answer questions through the production Hybrid RRF pipeline
(`google:gemini-embedding-001@768` + `google:gemini-3.5-flash-lite`, fallback unset, `k = 60`, top-`6` context):

| Size / Overlap | Chunks | Avg chars | Recall@1 | Recall@5 | Recall@6 | MRR | KW zero-result | Citations | Fallbacks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`300` / `20%` (chosen)** | 5,374 | 742.6 | 20.0% | **72.5%** | **72.5%** | 0.383 | 0/50 (0.0%) | **29/40 (72.5%)** | 8/10 (false: 2) |
| `500` / `10%` (baseline) | 3,450 | 1045.4 | **27.5%** | 67.5% | 67.5% | **0.427** | 0/50 (0.0%) | 27/40 (67.5%) | 8/10 (false: 2) |
| `300` / `10%` | 5,158 | 741.4 | 17.5% | 70.0% | 70.0% | 0.355 | 0/50 (0.0%) | 28/40 (70.0%) | 9/10 (false: 2) |
| `800` / `10%` | 2,707 | 1292.2 | 25.0% | 57.5% | 60.0% | 0.381 | 0/50 (0.0%) | 24/40 (60.0%) | 10/10 (false: 2) |
| `300` / `0%` | 4,727 | 770.0 | 22.5% | 72.5% | 72.5% | 0.408 | 0/50 (0.0%) | 27/40 (67.5%) | 9/10 (false: 2) |

End-to-end comparison on `main` (`9bd590b`, `500 / 10%` baseline vs `300 / 20%` chosen):

- **`500` / `10%` (baseline):** `Recall@1 = 27.5%` (95% Wilson CI `[16%, 43%]`), `Recall@5 = 67.5%` (`[52%, 80%]`),
  `Vector Recall@5 = 25/40` (`62.5%`), `MRR = 0.427`, `Correct citations = 27/40` (`67.5%`, 95% Wilson CI `[52%, 80%]`),
  `Correct fallbacks = 8/10` (`80.0%`, false fallbacks: `2`).
- **`300` / `20%` (chosen):** `Recall@1 = 20.0%` (`-7.5 pp`, 95% Wilson CI `[10%, 35%]`), `Recall@5 = 72.5%` (`+5.0 pp`,
  95% Wilson CI `[57%, 84%]`), `Vector Recall@5 = 29/40` (`72.5%`, `+10.0 pp`), `MRR = 0.383` (`-0.044`),
  `Correct citations = 29/40` (`72.5%`, `+5.0 pp`, 95% Wilson CI `[57%, 84%]`, overlapping `[52%, 80%]`),
  `Correct fallbacks = 8/10` (`80.0%`, false fallbacks: `2`). By language on `R@5`: `en` `15/18` (`83.3%`), `vi` with
  diacritics `13/19` (`68.4%`), `vi` without diacritics `1/3` (`33.3%`).
- **Per-question deltas (`eval:compare`, `500 / 10% -> 300 / 20%`):** `citations` had `4` improved (`T08`, `T22`, `T33`,
  `T38`) and `2` regressed (`T05`, `T37`); `retrieval` had `8` improved (`T04`, `T08`, `T11`, `T21`, `T22`, `T24`, `T33`,
  `T38`) and `10` regressed (`T05`, `T09`, `T12`, `T16`, `T18`, `T27`, `T28`, `T34`, `T37`, `T40`); `fallbacks` had `N03`
  improved and `N02` regressed.
- **Overlap comparison at `300` tokens:** `300 / 20%` improves on `300 / 10%` in every retrieval and citation metric
  (`+2.5 pp` `Recall@5`, `+2.5 pp` `Correct citations`, `+2.5 pp` `Recall@1`, `+0.028` `MRR`, and `+10.5 pp` on Vietnamese
  questions with diacritics `11/19 -> 13/19`, trading `1` no-answer regression `N02`). While `300 / 0%` matches
  `72.5%` `Recall@5` with `0.408` `MRR`, it drops `2` cited answers (`27/40` vs `29/40`, including rank-`1` misses on
  `T13` and `T27`).
- **Hypothesis (chunk size):** Larger chunks (`500` to `800` tokens) pack multiple unrelated clauses per chunk, lowering
  vector `Recall@5` (`62.5%` at `500` and `70.0%` at `800` vs `72.5%` at `300`) and reducing top-`5` / top-`6` retrieval
  and citation accuracy.
- **Hypothesis (overlap):** `0%` overlap drops adjacent context across clause splits (`27/40` citations despite `29/40`
  `Recall@5`), whereas `20%` overlap (`60` tokens) retains enough surrounding context so all `29/29` retrieved gold
  top-`6` hits pass citation validation.
- **Observed rank-1 breakdown on full corpus (`300 / 20%`):** Across the `32` answerable questions where the
  canonical gold PDF page did not rank `#1`, **`20`** had a `.docx` copy of club guidelines at rank `#1` (`T02`,
  `T03`, `T05`, `T06`, `T08`, `T09`, `T13`, `T14`, `T15`, `T16`, `T18`, `T22`, `T23`, `T28`, `T30`, `T31`, `T34`, `T36`,
  `T38`, `T40`), **`8`** had another guideline PDF at rank `#1` (`T01`, `T07`, `T20`, `T27`, `T32`, `T33`, `T37`, `T39`),
  and `0` had a Vietnamese statutory DOCX at rank `#1` (statutory keyword-only hits appeared at rank `#2` in `5` of the
  `10` rank regressions: `T05`, `T12`, `T27`, `T34`, `T40`). Because gold labels point only to the canonical guideline
  PDF pages, these top-ranked duplicate `.docx` hits count as rank-`1` misses for `MRR` and `Recall@1` while top-`6`
  context still surfaces the gold PDF chunk (`72.5%` `Recall@5` and `72.5%` `Correct citations`).

## Decision

Set `CHUNK_TARGET_TOKENS = 300` (~`1,200` characters), `CHUNK_OVERLAP_RATIO = 0.2` (`60` overlap tokens), and
`PIPELINE_VERSION = "v3"` in `ingest/config.py`, then re-index approved documents on these values. Note that
`parse_sheet.py` uses `BUDGET_BEFORE_OVERLAP_TOKENS`, so spreadsheet blocks drop from `450` tokens (at `500 / 10%`) to
`240` tokens (increasing XLSX chunks across the EBMB corpus from `1,168` to `2,518`), while the tuning questions
currently cover PDFs only.

## Consequences

- **Retrieval & citation gains (`500 / 10% -> 300 / 20%` on `main` `9bd590b`):** `+5.0 pp` `Recall@5` (`67.5% -> 72.5%`),
  `+10.0 pp` Vector `Recall@5` (`62.5% -> 72.5%`), and `+5.0 pp` `Correct citations` (`27/40 = 67.5% -> 29/40 = 72.5%`),
  with `Correct fallbacks` unchanged at `8/10` (`80.0%`, `2` false fallbacks).
- **Losses & trade-offs (`500 / 10% -> 300 / 20%`):** `Recall@1` drops `-7.5 pp` (`27.5% -> 20.0%`), `MRR` drops
  `-0.044` (`0.427 -> 0.383`), and per-question retrieval rank shifts `8` questions better vs `10` worse (`T05`, `T09`,
  `T12`, `T16`, `T18`, `T27`, `T28`, `T34`, `T37`, `T40`), with overlapping 95% Wilson CIs (`[52%, 80%]` vs
  `[57%, 84%]`).
- **Why `Recall@5` and citations decide:** the answering pipeline passes all top-`6` merged chunks (`TOP_K = 6`) to the
  generator, so moving a gold chunk from rank `1` to ranks `2` to `5` still yields a grounded, validly cited answer.
  Here `8` of the `10` rank regressions (`T09`, `T12`, `T16`, `T18`, `T27`, `T28`, `T34`, `T40`) stayed within top-`5`
  and remained validly cited, while `4` questions (`T08`, `T22`, `T33`, `T38`) gained valid citations against `2` lost
  (`T05`, `T37`).
- **Index size & re-indexing:** increases chunk count by `55.8%` across the `418` chunked EBMB files (`3,450 -> 5,374`
  chunks), within sequential pgvector search latency for the MVP corpus, and bumping `PIPELINE_VERSION` to `"v3"`
  ensures existing `"v2"` documents are re-chunked rather than skipped.
- **Rank-1 duplicates & ingestion follow-up:** `.docx` guideline copies ranked `#1` on `20` of `32` non-rank-`1`
  questions (including `7` of the `10` rank regressions: `T05`, `T09`, `T16`, `T18`, `T28`, `T34`, `T40`), and `1` EBMB
  PDF emitted `\x00` NUL bytes in `3` to `4` chunks (stripped prior to PostgreSQL evaluation here, tracked separately in
  issue `#292`).
- **Hold-out re-check before pilot:** re-check chunk size and overlap on the 20 hold-out questions before the pilot, because the numbers above come from 40 tuning questions with overlapping confidence intervals.
