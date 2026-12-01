# 0019 Chunk size and overlap tuned to 300 tokens and 10 percent

Status: proposed
Date: 2026-12-01   Decided by: AI/RAG 3 (Minh Long)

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

We evaluated the 5 required configurations on the 4 canonical `Student Life Guidelines` PDFs only (`40` tuning plus `10`
no-answer questions) using the pre-merge evaluation runner (`commit 2f570d380974`, before the `#280` to `#285` SQL
keyword and top-6 fixes merged to `main`), with `google:gemini-embedding-001@768`, `k = 60`, and top-`6` context. These
provisional numbers will be replaced before merge by a full-corpus re-run on `main` over the `472` downloaded
supported EBMB files (`443` distinct by SHA-256: `422` parseable, of which `418` yield chunks and `4` produce `0`
chunks, plus `21` skipped due to encryption, legacy Office format, or missing text layer; `5,158` chunks at `300` vs
`3,450` at `500`):

| Size / Overlap | Chunks | Avg chars | Recall@1 | Recall@5 | Recall@6 | MRR | KW zero-result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`300` / `10%`** | 149 | 943.1 | **55.0%** | **90.0%** | **90.0%** | **0.670** | 6/50 (12.0%) |
| `500` / `10%` (baseline) | 105 | 1315.2 | 55.0% | 80.0% | 82.5% | 0.639 | 6/50 (12.0%) |
| `800` / `10%` | 77 | 1727.9 | 52.5% | 77.5% | 82.5% | 0.610 | 6/50 (12.0%) |
| `300` / `0%` | 149 | 890.4 | 52.5% | 87.5% | 90.0% | 0.658 | 6/50 (12.0%) |
| `300` / `20%` | 149 | 1001.9 | 50.0% | 85.0% | 87.5% | 0.629 | 6/50 (12.0%) |

Provisional end-to-end comparison (`500 / 10%` vs `300 / 10%`) with `google:gemini-3.5-flash-lite` (fallback unset):

- **`500` / `10%` (baseline):** `Recall@1 = 55.0%` (95% Wilson CI `[40%, 69%]`), `Correct citations = 32/40` (`80.0%`,
  95% Wilson CI `[65%, 90%]`), `Correct fallbacks = 10/10` (`100.0%`, false fallbacks: `4`).
- **`300` / `10%` (chosen):** `Recall@1 = 55.0%` (95% Wilson CI `[40%, 69%]`, equal to baseline),
  `Correct citations = 36/40` (`90.0%`, `+10.0 pp`, 95% Wilson CI `[77%, 96%]`, overlapping baseline interval `[65%, 90%]`),
  `Correct fallbacks = 10/10` (`100.0%`, false fallbacks: `1`). By language on `R@5`: `en` `17/18` (`94.4%`), `vi` with
  diacritics `16/19` (`84.2%`), `vi` without diacritics `3/3` (`100.0%`).
- **Per-question deltas (`eval:compare`):** `citations` had `5` improved (`T07`, `T12`, `T15`, `T19`, `T21`) and `1`
  regressed (`T06`); `retrieval` had `9` improved (`T02`, `T07`, `T15`, `T19`, `T21`, `T31`, `T36`, `T37`, `T38`) and `5`
  regressed (`T04`, `T05`, `T06`, `T12`, `T27`).

- **Hypothesis:** Larger chunks (`500` to `800` tokens) pack multiple unrelated clauses per chunk, diluting cosine
  similarity (`Recall@5` drops from `90.0%` to `80.0%` and `77.5%`).
- **Hypothesis:** `0%` overlap hurts continuity across piece splits (`87.5%` `Recall@5`, `0.658` `MRR`), while `20%`
  overlap repeats neighbouring noise (`85.0%` `Recall@5`, `0.629` `MRR`).

## Decision

Set `CHUNK_TARGET_TOKENS = 300` (~`1,200` characters), keep `CHUNK_OVERLAP_RATIO = 0.1` (`30` overlap tokens), and bump
`PIPELINE_VERSION` to `"v3"` in `ingest/config.py`, then re-index approved documents after the final `main` benchmark
confirms these settings. Note that `parse_sheet.py` uses `BUDGET_BEFORE_OVERLAP_TOKENS`, so spreadsheet blocks drop
from `450` to `270` tokens (spreadsheet impact was not covered in the PDF-only provisional sweep).

## Consequences

- **Provisional retrieval & citation gain (pre-fix runner, PDF-only):** `+10.0 pp` `Recall@5` (`80.0% -> 90.0%`),
  `+0.031` `MRR` (`0.639 -> 0.670`), `+10.0 pp` citation accuracy (`80.0% -> 90.0%`), and false fallbacks reduced from
  `4` to `1` across the `4` guideline PDFs.
- **Index size & re-indexing:** increases chunk count by `41.9%` on the 4 guideline PDFs (`105 -> 149` chunks), within
  sequential pgvector search latency for the MVP corpus, and bumping `PIPELINE_VERSION` to `"v3"` ensures existing `"v2"`
  documents are re-chunked rather than skipped.
- **Pre-fix observation to verify after `main` re-run:** at `commit 2f570d380974`, the remaining `4` Hybrid RRF misses at
  `300 / 10%` (`T06`, `T17`, `T32`, `T33`) ranked in vector top-5 (`vecRank` `2` to `5`) and fell outside top-6 under the
  pre-fix evaluation keyword query; verify whether `#280` to `#285` on `main` and the full EBMB sweep (`443` distinct
  files, `422` parseable) resolve this before changing chunk size further.
