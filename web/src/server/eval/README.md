# Full pipeline evaluation (PBI-013)

End-to-end evaluation over the tuning and no-answer question sets (#100 to #102). Unlike the retrieval smoke test (`retrieval/README.md`), this runner executes the real answering pipeline (`session -> rewriteFollowUp -> embedQuestion -> search (vector + keyword) -> mergeRrf -> rerank -> threshold -> generate -> checkCitations -> stream`) through `chat/index.ts`, backed by exact cosine vector search and the production SQL keyword function (`supabase/migrations/0006_search_keyword.sql`, with the stop-word list of `0012_search_stop_word_collisions.sql`, and `0013_search_keyword_citation_fields.sql`, which adds the citation fields) running inside in-process Postgres (`PGlite`).

## Privacy boundary

Real club documents, tuning questions, embedding caches, and result JSON files stay under `fixtures/private/eval/` (git-ignored). Only the synthetic `web/src/server/eval/example/` files are committed. Never include real club documents, private question text, or chunk text in commits or CI logs. Running `--mode gateway` against real club documents requires an approved API key tier per `#73` and `#141`, and refuses to run while `AI_CHAT_FALLBACK_MODEL` is set so every answer is attributed to `AI_CHAT_MODEL`.

## Run it

From `web/`:

```sh
# Offline synthetic smoke check (zero network calls):
bun run eval \
  --chunks src/server/eval/example/chunks.jsonl \
  --questions src/server/eval/example/questions.jsonl \
  --mode fake

# Real tuning + no-answer sets using the AI gateway (`web/.env.local`):
bun run eval --mode gateway
```

| Flag              | Default                                                                                                             | Meaning                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--chunks`        | `../fixtures/private/eval/chunks.jsonl`                                                                             | Chunks JSONL (`camelCase`)                                                                                                                                                                                                                                         |
| `--questions`     | `../fixtures/private/eval/tuning/questions.jsonl`                                                                   | Tuning questions JSONL (`camelCase`)                                                                                                                                                                                                                               |
| `--no-answer`     | `../fixtures/private/eval/no-answer/questions.jsonl` _(auto-merged if using default `--questions` and file exists)_ | Additional no-answer questions JSONL                                                                                                                                                                                                                               |
| `--mode`          | `fake`                                                                                                              | `fake` (offline bag-of-words embedder + extractive model) or `gateway` (live `AI_EMBEDDING_MODEL` + `AI_CHAT_MODEL`)                                                                                                                                               |
| `--out`           | `../fixtures/private/eval/results/<commit>.json`                                                                    | Result JSON named by the 12-char commit prefix (auto-suffixed `-2.json`, `-3.json`, ... if the default exists; fails before loading adapters if an explicit `--out` already exists without `--force`)                                                              |
| `--force`         | off                                                                                                                 | Overwrite an existing output file instead of auto-suffixing or refusing `--out` overwrite                                                                                                                                                                          |
| `--cache`         | `../fixtures/private/eval/embedding-cache.json`                                                                     | SHA-256 vector cache shared across reruns                                                                                                                                                                                                                          |
| `--no-cache`      | off                                                                                                                 | Re-embed everything and do not write the cache                                                                                                                                                                                                                     |
| `--no-rewrite`    | off                                                                                                                 | Skip `rewriteFollowUp` so follow-up or tuning sets can be benchmarked with rewriting disabled                                                                                                                                                                      |
| `--search`        | `bilingual`                                                                                                         | `bilingual` runs the steps of the live chat (ADR 0040: vectors, BM25 in two languages, one optional query rewrite). `hybrid` runs the older search, which the live site uses only with `CHAT_BILINGUAL_SEARCH=false`. Results before 24 Dec 2026 were all `hybrid` |
| `--no-rerank`     | off                                                                                                                 | Bypass `rerank` and slice merged candidates directly to `MERGED_CONTEXT_LIMIT` (6) for A/B benchmarking                                                                                                                                                            |
| `--judge-support` | off                                                                                                                 | Run the automatic per-sentence citation-support judge (1 chat-model call per cited sentence) and write isolated triage/token/latency/`costAtFlashLitePricesUsd` telemetry into `citationSupportJudge` without overwriting hand-labelled `supportedShare`           |
| `--max-vnd`       | none                                                                                                                | Hard budget in VND. Before each provider call, retries included, the highest price it can have must fit in what is left, or the run stops                                                                                                                          |
| `--resume`        | off                                                                                                                 | Continue a stopped run of the same code, inputs and models. Finished questions are not asked again and the earlier bill counts                                                                                                                                     |

Terminal stdout reports IDs and numeric measurements only, never question or chunk prose. Each run outputs the six PBI-013 metrics (`correctAnswers`, `correctCitations`, `correctFallbacks`, `Recall@1`/`@5`/`@6`, `MRR`, and `keywordZeroResultRate`) plus `Supported share` (`faithfulnessReview.supportedSentences / citedSentences`, left pending until manual review or `eval:rescore --support-labels`) to track citation attribution across 20 to 30 answers.

- **Citation rule (`correctCitations`):** An answerable response passes when every `[n]` marker resolves to a retrieved chunk (`1 <= n <= retrievedChunks.length`) AND at least one cited chunk matches the gold location (even if other valid markers accompany it). Support-label validation resolves each `[n]` through `citations` (number -> `chunkId`), falling back to `retrievedChunks[n - 1]` when `citations` is omitted for pre-#457 saved results (#457).
- **`expectedFacts` rule:** Facts match contiguous whole-token sequences across case, Unicode diacritics, citation markers, and bilingual numeric formatting: decimal commas and decimal points match each other (`1,5` equals `1.5` and `2,5 %` equals `2.5%`), consistent dot or comma thousands grouping is normalized (`50.000` equals `50,000` and `1.250,5` equals `1,250.5`), leading minus signs including Unicode minus (`\u2212`) are preserved unless attached inside an alphanumeric or percent range like `2024-2025` or `10%-20%` (`-5%` does not match `5%`), and trailing decimal zeros stay significant as written (`3.10` does not match `3.1`, and `2.0` does not match `2`). Space-separated thousands split into separate tokens, unspaced comma lists like `pages 3,4` parse as a decimal (`3.4`), and authors should still phrase facts specifically enough to exclude negations (for example, prefer exact values or phrases rather than bare `"allowed"`, which also matches `"not allowed"`).
- **Manual review, support labels & rescoring:** Free-text answers without `expectedFacts` stay `null` (`manualCorrect: null`) until reviewed, and `faithfulnessReview.supportedSentences` starts as `null`. After filling `manualCorrect` (`true`/`false`), editing `supportedSentences`, or labelling sentences in `fixtures/private/eval/tuning/support-labels.jsonl` (validated strictly against `extractCitedSentences`), recompute `scores` and `metrics.faithfulness.supportedShare` with:

```sh
bun run eval:rescore ../fixtures/private/eval/results/<result>.json
bun run eval:rescore ../fixtures/private/eval/results/<result>.json \
  --support-labels ../fixtures/private/eval/tuning/support-labels.jsonl
```

## Compare two runs by commit or file (`#102`)

```sh
# Compare by git refs stored under fixtures/private/eval/results/:
bun run eval:compare HEAD~1 HEAD

# Or compare any two result JSON files directly, including eval/baseline.json
# (pass --allow-mismatch when settings intentionally differ, e.g., chunk sweep):
bun run eval:compare ../eval/baseline.json ../fixtures/private/eval/results/run-b.json
```

`eval:compare` reads both full `pipeline-eval` files and aggregate `pipeline-eval-baseline` files (`eval/baseline.json`), refuses differing question ID sets (even with `--allow-mismatch`) or differing question counts against a baseline, refuses differing `mode`, `models`, `promptVersion`, `inputs` (when both files carry them), or `chunkCount` unless `--allow-mismatch` is passed, picks the newest run by `createdAt` when a commit or git ref has multiple suffixed reruns (`-2.json`, `-3.json`, ...; pass an explicit path or `<commit>-2` to target a specific rerun, which fails if that rerun is missing), and prints full metadata, `dirty` status, two-sided 95% Wilson score confidence intervals for both runs, signed deltas, direction (`better`/`worse`/`same`/`n/a`), and improved/regressed question IDs (unavailable when either side is an aggregate baseline).

### Record aggregate baseline (`#120`)

Derive `eval/baseline.json` from a clean `pipeline-eval` result file without committing private document names, question prose, `inputs`, or per-question rows (pass `--allow-dirty` only for local experiments):

```sh
bun run eval:baseline ../fixtures/private/eval/results/<commit>.json --out ../eval/baseline.json
```

## Rights, cost log and groups

- **Rights:** a question is asked with the role in its `audience` (`member` or `ebmb`, EBMB without one). The search runs under the read rule of the live site, `supabase/migrations/0005_read_by_level.sql`, so a chunk needs its `accessLevel`; without one only EBMB finds it. The run ends if a member question ever finds an EBMB passage.
- **Same passages as the live site:** export the stored `chunkId`, `documentId`, `textHash` and `embedding` with each chunk. Then no chunk is embedded again, and copies and documents with the same name are told apart as on the live site.
- **Cost log:** with `--max-vnd`, `<out>.calls.jsonl` has a start and an end line for each provider call: question id, step, model, provider request id, tokens, price and status. A call that never reports its tokens stays booked at its highest price. `<out>.progress.jsonl` has the finished questions. Keep both private.
- **Groups:** `bun run eval:groups <result.json>` scores each `tags` value, category, audience, language and document type. Clarification questions, questions tagged `read_by_hand` and cited answers with no `expectedFacts` wait for `manualCorrect`.

## Unified `camelCase` JSONL schema

Every chunk line provides `chunkId`, `documentName`, `text`, optional `embedText` (enriched text with document/section prefix from `EnrichStep`), and its location (`page`, `section`, `sheet` + `row`/`rowEnd`). A short letter or minutes file has none, and its `gold` is then the document name alone. Use `fixtures/private/eval/chunks.jsonl` for the multi-format export read by `bun run eval` (PDF, DOCX, XLSX, and CSV, where `page` is 1-based for PDFs); the page-only smoke runner `bun run eval:retrieval` reads `fixtures/private/eval/retrieval-chunks.jsonl` instead (`retrieval/README.md`).

```json
{"chunkId":"handbook.pdf#0","documentName":"handbook.pdf","page":2,"text":"Club membership fee..."}
{"chunkId":"policy.docx#1","documentName":"policy.docx","section":"Governance > Elections","text":"Board elections..."}
{"chunkId":"budget.xlsx#0","documentName":"budget.xlsx","sheet":"Events","row":2,"rowEnd":4,"text":"[Events, rows 2-4]\n..."}
```

Every question line provides `id`, `question`, `gold` (`null` for no-answer), optional `history` (`[{role: "user" | "assistant", text}]`, same turn shape as `docs/MODELS.md`), `language` (`"en" | "vi" | "mixed"`), `typedWithoutDiacritics`, `expectedAnswer`, and `expectedFacts`:

An entry of `expectedFacts` can be a list of accepted wordings of one fact, for example `["two weeks", "2 tuần"]`. Optional `evidence` lists groups of phrases: a passage from any document that holds every phrase of one group also counts as gold, because the club keeps the same rule in several documents. Make each group specific enough that only a passage with the answer matches.

`pairId` joins the English and the Vietnamese form of one question (#467). A pair is exactly one `en` and one `vi` row with the same `gold`, or the run stops. The report then counts the pairs that pass in both languages, only in English, only in Vietnamese, or in neither. A question passes when it cites its gold and states no wrong fact, or, for a no-answer question, when it gives the fallback. Keep both forms in the same set: never one in tuning and one in hold-out.

```json
{"id":"q-01","question":"What is the fee?","language":"en","typedWithoutDiacritics":false,"expectedAnswer":"50,000 VND","expectedFacts":["50,000 VND"],"gold":{"documentName":"handbook.pdf","page":2}}
{"id":"f-01","question":"How much is it per semester?","history":[{"role":"user","text":"Tell me about club membership."},{"role":"assistant","text":"Members pay a semester fee."}],"language":"en","gold":{"documentName":"handbook.pdf","page":2}}
{"id":"q-41","question":"Who won the 2018 World Cup?","gold":null}
```

`category` says what a question tests, and each category gets its own line in the report:

| Category        | `gold`             | Also needed                    | Passes when                                  |
| --------------- | ------------------ | ------------------------------ | -------------------------------------------- |
| `lookup`        | yes                |                                | cites the gold and states no wrong fact      |
| `spreadsheet`   | with `row`         |                                | the same                                     |
| `multi_turn`    | yes                | `history`                      | the same                                     |
| `conflict`      | one of the sources | both values in `expectedFacts` | cites the gold and gives every value         |
| `unanswerable`  | `null`             |                                | gives the fallback                           |
| `clarification` | `null`             | no `history`                   | a person reads the reply: it should ask back |

`audience` (`member` or `ebmb`) says who asks. A `member` question needs its gold in a chunk with `"accessLevel": "member"`, or the run stops. The runner does not filter by level: to measure what a member gets, pass a chunks file with member documents only.

Synthetic examples: `example/category-chunks.jsonl` and `example/category-questions.jsonl`. Real questions, answers and passages stay in `fixtures/private/`, which git ignores.

## Export chunks from `ingest/` (with `EnrichStep`)

From `ingest/` inside its virtual environment, export PDF/DOCX/XLSX/CSV chunks from `fixtures/private/docs/` with contextual enrichment matching production embeddings:

```sh
python - <<'PY'
import json, pathlib
from models.chunk import Context
from steps.chunk import ChunkStep
from steps.enrich import EnrichStep
from steps.parse import ParseStep

docs = pathlib.Path("../fixtures/private/docs")
out = pathlib.Path("../fixtures/private/eval/chunks.jsonl")
out.parent.mkdir(parents=True, exist_ok=True)
steps = (ParseStep(), ChunkStep(), EnrichStep())

with out.open("w", encoding="utf-8") as f:
    for path in sorted(docs.iterdir()):
        if path.suffix.lower() not in {".pdf", ".docx", ".xlsx", ".csv"}:
            continue
        ctx = Context(document_id=path.name, path=str(path), title=path.name)
        for step in steps:
            step.run(ctx)
        for i, c in enumerate(ctx.chunks):
            embed_text = ctx.embed_texts[i] if i < len(ctx.embed_texts) else c.text
            row = {
                "chunkId": f"{path.name}#{c.chunk_index}",
                "documentName": path.name,
                "page": c.page,
                "section": c.section,
                "sheet": c.sheet,
                "row": c.row,
                "text": c.text,
                "embedText": embed_text,
            }
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
PY
```

## Run on demand in CI (`#124`)

From the repository **Actions** tab, open **Evaluation** (`.github/workflows/eval.yml`) and click **Run workflow**:

- **`mode` (`fake` or `gateway`, default `fake`):** `fake` runs offline against the synthetic `example/` fixtures with zero secrets; `gateway` runs the live AI gateway on the same synthetic fixtures and requires repository secrets `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, and `GEMINI_API_KEY` (optional repository variables: `AI_CHAT_MODEL`, `AI_EMBEDDING_MODEL`).
- **`no_rewrite` (`false` or `true`, default `false`):** passes `--no-rewrite` to skip `rewriteFollowUp`.
- **Privacy & artifacts:** the workflow runs only on committed synthetic `example/` fixtures so uploaded artifacts (`eval-results-<mode>-<run_id>`, storing `fixtures/private/eval/results/*.json` for 30 days) never contain club documents or private question prose on this public repository.

### Compare keyword ranking after deduplication (#302)

From `web/`, run `bun --conditions=react-server src/server/eval/keywordRanking.ts` for the bundled synthetic smoke test. To measure an approved private set offline, supply all four flags. The cache must already contain document and query vectors with the exact model identifier used by the evaluation runner. Missing vectors stop the comparison. It never requests embeddings or writes a cache.

```sh
dir=../fixtures/private/eval
bun --conditions=react-server src/server/eval/keywordRanking.ts \
  --chunks "$dir/chunks.jsonl" --questions "$dir/tuning/questions.jsonl" \
  --cache "$dir/embedding-cache.json" --model 'google:gemini-embedding-001@768'
```

This benchmark opts into the #149 migrations in memory. It compares `ts_rank_cd` with normalization 0, 1 and 5 (1 | 4), then `ts_rank` with 0 and 1. It keeps the same exact cosine results for all five, merges the lists with the chat module's reciprocal rank fusion, and scores the first gold location. Recall@5 and MRR cover answerable questions only. MRR uses up to 20 keyword matches or 6 fused matches. Keyword time in milliseconds measures the local SQL call after one warm-up. It excludes setup, embeddings and generation.

Keep the final question set with its authorized evaluator. Record aggregate results separately for each set. Do not choose a production ranking from synthetic scores.

See the [retrieval comparison and decision](../../../../eval/benchmarks/bilingual-retrieval.md) for the exploratory SQL results and the separate local BM25 and query rewrite experiments. The command above covers the five SQL choices only.
