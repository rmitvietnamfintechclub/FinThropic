# Citation Support Benchmark (`#151`, `PBI-020.7`)

Date: 2026-12-09
Baseline evaluated: `0c67938` (`eval/baseline.json`, `fixtures/private/eval/results/baseline-0c67938.json`)
Corpus: `5,374` chunks across `418` EBMB documents (`300` tokens, `20%` overlap, pipeline `v3`)
Generation model (`eval/baseline.json`): `google:gemini-3.5-flash-lite`
Automatic judge model: `google:gemini-3.5-flash-lite` (`AI_CHAT_FALLBACK_MODEL=""`, `1` call per cited sentence)
Private label file: `fixtures/private/eval/tuning/support-labels.jsonl` (git-ignored)

## 1. Setup and Rubric

Existing pipeline checks verify that every `[n]` marker points to a retrieved chunk (`#88`, `checkCitationsStep`) and that every uncited factual paragraph or list item is marked `noSource` (`#89`). As Wallat et al. (_Correctness is not Faithfulness in RAG Attributions_, `arXiv:2412.18004`) highlight, attribution existence alone does not guarantee that the cited passage actually supports the sentence. Following Gao et al. (_ALCE_, `arXiv:2305.14627`) and Es et al. (_RAGAS_, `arXiv:2309.15217`), this study measures per-sentence citation attribution directly on the baseline tuning run.

Sample selection (`30` answers, `94` cited sentences):

- First `30` answerable tuning questions answered with at least one valid citation in `baseline-0c67938.json` (`T01` through `T32`, skipping the `2` false fallbacks `T10` and `T15`): `16` Vietnamese (`41` cited sentences) and `14` English (`53` cited sentences), averaging `3.13` cited sentences per answer (`min = 1`, `max = 11`).
- Sentence segmentation uses `splitAnswerSentences` and `extractCitedSentences` (`web/src/server/eval/sentenceSplit.ts`), which reuse `stripMarkdownCodeBlocks` from the `chat` module, keep trailing `[n]` citation markers attached to their sentence, and avoid splitting on abbreviations or numbered list prefixes.

Hand-labelling rubric (stored per sentence in `fixtures/private/eval/tuning/support-labels.jsonl`, without copying private club text into the public repository):

- `supported`: all factual claims, numbers, dates, deadlines, section identifiers, roles, conditions, and scope qualifiers in the sentence are directly entailed by the union of its cited chunks (cross-lingual English to Vietnamese translation counts as supported when faithful).
- `partly_supported`: the main answer aligns with the cited chunks, while one specific detail is overstated, adds an unstated section number, or mistranslates a named body.
- `not_supported`: the core claim contradicts the cited chunks or is absent from them.

Automatic judge baseline: `evaluateCitationSupport` (`web/src/server/eval/citationSupport.ts`) sends one `LanguageModel.generate` call per cited sentence with the isolated target sentence, the union of its cited passages, and strict binary attribution instructions returning JSON `{"verdict":"supported"}` or `{"verdict":"not_supported"}` (failing closed on parse errors). When invoked with `bun run eval --judge-support`, judge telemetry (including `supportedShare` and `costAtFlashLitePricesUsd`) is stored under top-level `citationSupportJudge`, leaving hand-labelled `metrics.faithfulness.supportedShare` isolated for `eval:compare`.

## 2. Hand-Labelled Baseline Support Share

| Slice (`30` answers total) | Answers | Cited Sentences | `supported` | `partly_supported` | `not_supported` | Strict Supported Share (`95%` Wilson CI) | Lenient Share (`supported + partly`) |
| -------------------------- | ------: | --------------: | ----------: | -----------------: | --------------: | ---------------------------------------: | -----------------------------------: |
| **Overall**                |    `30` |            `94` |        `91` |                `3` |             `0` |           **`96.8%`** (`[91.0%, 98.9%]`) |                             `100.0%` |
| English (`en`)             |    `14` |            `53` |        `53` |                `0` |             `0` |         **`100.0%`** (`[93.2%, 100.0%]`) |                             `100.0%` |
| Vietnamese (`vi`)          |    `16` |            `41` |        `38` |                `3` |             `0` |           **`92.7%`** (`[80.6%, 97.5%]`) |                             `100.0%` |

Abstract error taxonomy across the `3` `partly_supported` sentences (no private prose exposed):

1. `T12` (`vi`, sentence `1`): cites a section number and a qualifier (`new`) absent from the cited passage, even though the substantive deadline numbers match the source chunks.
2. `T21` (`vi`, sentence `1`): mistranslates the sector keyword in one government agency title when translating English policy prose into Vietnamese.
3. `T30` (`vi`, sentence `0`): infers an unqualified exemption below a numeric threshold from an upper-bound reporting rule, overlooking the adjacent warning in the cited passage against unrecorded transactions.

Summary observations from hand review:

- Outright fabrication is `0 / 94` (`0.0%`), and strict unsupported share is low at `3 / 94 = 3.2%` across sentences (`3 / 30 = 10.0%` of answers contain at least one `partly_supported` sentence).
- Every attribution lapse occurred during cross-lingual English-to-Vietnamese synthesis, showing slight detail drift when paraphrasing across languages rather than fabricated chunks.
- `fixtures/private/eval/tuning/support-labels.jsonl` records the `94` sentence labels across these `30` baseline answers so `bun run eval:rescore <result.json> --support-labels ../fixtures/private/eval/tuning/support-labels.jsonl` populates `metrics.faithfulness.supportedShare` (`91 / 94 = 96.8%`).

## 3. Automatic Per-Sentence LLM Judge vs. Hand Labels

All `94` judge calls parsed cleanly (`0` parse failures). Treating any human label other than `supported` (`partly_supported` or `not_supported`) as the positive error class to flag:

| Slice             | Paired Sentences | Judge `supported` Share |      Strict Agreement | Cohen's Kappa | Confusion (`tp / fp / tn / fn`) |         Error Recall |   Flag Precision |
| ----------------- | ---------------: | ----------------------: | --------------------: | ------------: | ------------------------------- | -------------------: | ---------------: |
| **Overall**       |             `94` |     `80 / 94` (`85.1%`) | **`88.3%`** (`83/94`) |       `0.317` | `3 / 11 / 80 / 0`               | **`100.0%`** (`3/3`) | `21.4%` (`3/14`) |
| Vietnamese (`vi`) |             `41` |     `36 / 41` (`87.8%`) | **`95.1%`** (`39/41`) |       `0.725` | `3 / 2 / 36 / 0`                | **`100.0%`** (`3/3`) |  `60.0%` (`3/5`) |
| English (`en`)    |             `53` |     `44 / 53` (`83.0%`) |     `83.0%` (`44/53`) |       `0.000` | `0 / 9 / 44 / 0`                |        `n/a` (`0/0`) |   `0.0%` (`0/9`) |

Breakdown by hand-label class (overall `n = 94`):

- Human `supported` (`n = 91`): judge marked `80` `supported` (`87.9%` specificity) and `11` `not_supported` (`12.1%` false-alarm rate, spanning `5 / 30 = 16.7%` of answers: `T03`, `T04`, `T09`, `T20`, `T25`).
- Human `partly_supported` (`n = 3`): judge caught `3 / 3` (`100.0%` recall: `T12`, `T21`, `T30`).
- Human `not_supported` (`n = 0`): `0` observed in the `30`-answer sample.

Why all `11` false positives occur: evaluating one isolated sentence without the surrounding answer header or antecedent turn leaves pronouns (`T25`) and list-item fragments (`T03`, `T04`, `T09`, `T20`) underspecified relative to full prose chunks, especially when noisy PDF table spacing splits source words. While useful as a high-recall offline triage filter (`100%` error recall narrows human review from `94` sentences down to `14` flagged candidates), sending `21.4%`-precision flags straight to members would trigger false warnings on roughly `1` in `6` accurate answers.

## 4. Latency and Cost Comparison

Pricing follows `eval/benchmarks/relevance-gate.md` (`google:gemini-3.5-flash-lite` at `$0.30` per `1M` input tokens and `$2.50` per `1M` output tokens). Observed judge totals on `30` answers (`94` sentences): `73,971` total tokens (`73,165` estimated input tokens + `806` output tokens), averaging `787` tokens/sentence and `2,466` tokens/answer, totaling `$0.02396` across `30` answers (`$0.00080` per answer).

| Strategy                                            | Extra Calls / Answered Query |                Extra Latency (`mean / p95`) |               Extra Cost / Answer |                  Extra Cost / `9,000` Queries | Attribution Coverage                                                                                  |
| --------------------------------------------------- | ---------------------------: | ------------------------------------------: | --------------------------------: | --------------------------------------------: | ----------------------------------------------------------------------------------------------------- |
| **Existence check only** (`#88` + `#89`)            |                          `0` |                               `0 ms / 0 ms` |                        `$0.00000` |                                       `$0.00` | Proves `[n]` validity and marks uncited facts (`96.8%` strict supported baseline unmeasured)          |
| **Offline judge + hand audit** (`#151`, **chosen**) |  `0` live (`3.13` eval-only) | `0 ms` live (`1,997 ms / 6,562 ms` in eval) | `$0.00000` live (`$0.00080` eval) | `$0.00` live (`~$0.02` per `30`-answer audit) | Measures `supportedShare` in `PBI-013.2`; `100%` recall offline triage flags `14/94` sentences        |
| **Live per-sentence check**                         |    `+3.13` mean (up to `11`) |                     `+1,997 ms / +6,562 ms` |                       `+$0.00080` |                       `+$7.19` (`+22.2M` tok) | Blocks or warns on `3.2%` strict errors while misfiring on `12.1%` of supported sentences (`fp = 11`) |

## 5. Conclusion

1. The baseline pipeline already achieves `96.8%` strict (`100.0%` lenient) citation support across `94` sentences from `30` real-corpus answers, with `0` outright fabricated citations and `3` subtle Vietnamese translation or qualifier slips (`3.2%`).
2. A per-sentence `google:gemini-3.5-flash-lite` judge reaches `88.3%` strict agreement (`100%` error recall on the `3` `partly_supported` cases, `0.725` kappa on Vietnamese), making it well suited as an offline triage and estimator signal under `citationSupportJudge` (`bun run eval --judge-support`) alongside validated hand labels in `bun run eval:rescore --support-labels`.
3. Running that per-sentence judge live in the member chat path would add `+2.0 s` mean (`+6.6 s` p95) latency and `$7.19` per `9,000` queries while introducing a `12.1%` false-alarm rate against accurate answers (`21.4%` precision), so live checks remain out of the request path under ADR `0034`.
