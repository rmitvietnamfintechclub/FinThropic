# 0034 Measure citation support offline and keep live checks rule-based

Status: proposed
Date: 2026-12-09 Decided by: AI/RAG 3 (Minh Long)

## Context

The answering pipeline checks citation number existence (`#88`, `checkCitationsStep`) and marks uncited fact paragraphs or list items as `noSource` (`#89`). As Wallat et al. (_Correctness is not Faithfulness in RAG Attributions_, `arXiv:2412.18004`) report, up to `57%` of syntactically valid citations in one model setup lacked faithful attribution to the cited passages, showing that existence checks alone do not verify whether cited chunks entail the answer. Building on ALCE (`arXiv:2305.14627`, Gao et al.) and RAGAS (`arXiv:2309.15217`, Es et al.), Issue `#151` (`PBI-020.7`) measures citation support on `30` baseline answers (`94` cited sentences from `fixtures/private/eval/results/baseline-0c67938.json`, `5,374`-chunk EBMB corpus, `google:gemini-3.5-flash-lite`), adds `supportedShare` to `PBI-013.2` evaluation outputs (`web/src/server/eval/`), and evaluates whether a live per-sentence LLM check belongs in the answering path. Full per-slice tables are recorded in [eval/benchmarks/citation-support.md](../../eval/benchmarks/citation-support.md).

## Measured Results (`30` Answers, `94` Cited Sentences)

| Measurement                                      |                      Overall (`n = 94`) |       English (`n = 53`) |                  Vietnamese (`n = 41`) |
| ------------------------------------------------ | --------------------------------------: | -----------------------: | -------------------------------------: |
| **Hand-labelled `supported` (strict)**           |                 **`91 / 94` (`96.8%`)** |     `53 / 53` (`100.0%`) |                    `38 / 41` (`92.7%`) |
| Hand-labelled `partly_supported`                 |                       `3 / 94` (`3.2%`) |        `0 / 53` (`0.0%`) |                      `3 / 41` (`7.3%`) |
| Hand-labelled `not_supported`                    |                       `0 / 94` (`0.0%`) |        `0 / 53` (`0.0%`) |                      `0 / 41` (`0.0%`) |
| Lenient supported (`supported + partly`)         |                    `94 / 94` (`100.0%`) |     `53 / 53` (`100.0%`) |                   `41 / 41` (`100.0%`) |
| Judge strict agreement (`gemini-3.5-flash-lite`) |        `83 / 94` (`88.3%`, `κ = 0.317`) |      `44 / 53` (`83.0%`) |       `39 / 41` (`95.1%`, `κ = 0.725`) |
| Judge error catch recall / precision             | `3 / 3` (`100.0%`) / `3 / 14` (`21.4%`) | `n/a` / `0 / 9` (`0.0%`) | `3 / 3` (`100.0%`) / `3 / 5` (`60.0%`) |

Automatic judge resource usage across `30` answers (`94` calls, `0` parse failures): `73,971` total tokens (`2,466` tokens/answer, `787` tokens/sentence), `$0.02396` total (`$0.00080` per answer at `$0.30 / $2.50` per `1M` input/output tokens), `637 ms` mean latency per sentence (`810 ms` p95), and **`1,997 ms` mean (`6,562 ms` p95)** added latency per answered query.

## Options

1. **Existence check only:** keep `#88` and `#89` with zero attribution measurement in `PBI-013.2`. Avoids all judge calls, but leaves prompt changes and cross-lingual citation fidelity unmonitored.
2. **Offline citation-support measurement + rule-based live checks only (chosen):** integrate `supportedShare` into `web/src/server/eval/` (`metrics.ts`, validated `rescore.ts --support-labels`, and isolated `citationSupportJudge` telemetry via `run.ts --judge-support` without mixing into hand-labelled `metrics.faithfulness`), audit representative runs offline (`~$0.02` per `30` answers), and keep `checkCitationsStep` (`#88` + `#89`) strictly rule-based on live member traffic.
3. **Live per-sentence check in `checkCitationsStep`:** invoke an LLM judge on every cited sentence before responding to a member. Catches minor translation or scope drift (`100%` recall on `3` `partly_supported` cases), but adds `+2.0 s` mean (`+6.6 s` p95) end-to-end delay, `+$7.19` per `9,000` queries, and falsely flags `12.1%` of accurate supported sentences (`11` false positives out of `14` flags, largely isolated bullet fragments and pronoun references lacking surrounding answer context).

## Decision

Choose **Option 2 (offline measurement only)**. Do **not** add a live per-sentence LLM judge to the answering pipeline; rely on rule-based citation validation (`#88`) and uncited fact-block marking (`#89`) in production, while tracking `supportedShare` in offline evaluations via `bun run eval:rescore --support-labels` and `bun run eval --judge-support`.

## Consequences

- **Zero live latency and cost penalty:** saves `~2.0 s` mean (`~6.6 s` p95) latency and `~$7.19` per `9,000` answered queries compared with live per-sentence checking, while avoiding false warnings on valid list-style answers.
- **High-recall offline triage:** reviewers can run `bun run eval --judge-support` (stored separately in `citationSupportJudge`) after major prompt or model updates to surface suspect sentences (`100%` recall observed in this benchmark) before manual confirmation into `support-labels.jsonl`.
- **Re-evaluation trigger:** revisit a live verification step or stricter cross-lingual generation prompt if strict unsupported share (`partly_supported + not_supported`) exceeds `10%` or outright `not_supported` citations exceed `2%` on the upcoming `70`-question EBMB evaluation set or after changing `AI_CHAT_MODEL` / `PROMPT_VERSION`.
