# Full pipeline evaluation (PBI-013)

End-to-end evaluation over the tuning and no-answer question sets (#100–#102). Unlike the retrieval smoke test (`retrieval/README.md`), this runner executes the real answering pipeline (`session -> rewriteFollowUp -> embedQuestion -> search (vector + keyword) -> mergeRrf -> rerank -> threshold -> generate -> checkCitations -> stream`) through `chat/index.ts`.

## Privacy boundary

Real club documents, tuning questions, embedding caches, and result JSON files stay under `fixtures/private/eval/` (git-ignored). Only the synthetic `web/src/server/eval/example/` files are committed. Never include real club documents, private question text, or chunk text in commits or CI logs.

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

| Flag          | Default                                                                                                             | Meaning                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `--chunks`    | `../fixtures/private/eval/chunks.jsonl`                                                                             | Chunks JSONL (`camelCase`)                                                                                           |
| `--questions` | `../fixtures/private/eval/tuning/questions.jsonl`                                                                   | Tuning questions JSONL (`camelCase`)                                                                                 |
| `--no-answer` | `../fixtures/private/eval/no-answer/questions.jsonl` _(auto-merged if using default `--questions` and file exists)_ | Additional no-answer questions JSONL                                                                                 |
| `--mode`      | `fake`                                                                                                              | `fake` (offline bag-of-words embedder + extractive model) or `gateway` (live `AI_EMBEDDING_MODEL` + `AI_CHAT_MODEL`) |
| `--out`       | `../fixtures/private/eval/results/<commit>.json`                                                                    | Result JSON named by the 12-char commit prefix                                                                       |
| `--cache`     | `../fixtures/private/eval/embedding-cache.json`                                                                     | SHA-256 vector cache shared across reruns                                                                            |
| `--no-cache`  | off                                                                                                                 | Re-embed everything and do not write the cache                                                                       |

Terminal stdout reports IDs and numeric measurements only, never question or chunk prose.

## Unified `camelCase` JSONL schema

Every chunk line provides `chunkId`, `documentName`, `text`, optional `embedText` (enriched text with document/section prefix from `EnrichStep`), and at least one location (`page`, `section`, `sheet` + `row`/`rowEnd`):

```json
{"chunkId":"handbook.pdf#0","documentName":"handbook.pdf","page":2,"text":"Club membership fee..."}
{"chunkId":"policy.docx#1","documentName":"policy.docx","section":"Governance > Elections","text":"Board elections..."}
{"chunkId":"budget.xlsx#0","documentName":"budget.xlsx","sheet":"Events","row":2,"rowEnd":4,"text":"[Events, rows 2-4]\n..."}
```

Every question line provides `id`, `question`, `gold` (`null` for no-answer), optional `language` (`"en" | "vi" | "mixed"`), `typedWithoutDiacritics`, `expectedAnswer`, and `expectedFacts`:

```json
{"id":"q-01","question":"What is the fee?","language":"en","typedWithoutDiacritics":false,"expectedAnswer":"50,000 VND","expectedFacts":["50,000 VND"],"gold":{"documentName":"handbook.pdf","page":2}}
{"id":"q-41","question":"Who won the 2018 World Cup?","gold":null}
```

## Export chunks from `ingest/` (with `EnrichStep`)

From `ingest/` inside its virtual environment, export PDF/DOCX/XLSX/CSV chunks from `fixtures/private/docs/` with contextual enrichment matching production embeddings:

```sh
python - <<'PY'
import json, pathlib
from models.chunk import Context
from steps.chunk import chunk
from steps.enrich import EnrichStep
from steps.parse import parse
from steps.parse_docx import parse_docx
from steps.parse_sheet import parse_sheet

docs = pathlib.Path("../fixtures/private/docs")
out = pathlib.Path("../fixtures/private/eval/chunks.jsonl")
out.parent.mkdir(parents=True, exist_ok=True)
enrich = EnrichStep()

with out.open("w", encoding="utf-8") as f:
    for path in sorted(docs.iterdir()):
        suffix = path.suffix.lower()
        if suffix == ".pdf":
            units = parse(str(path))
        elif suffix == ".docx":
            units = parse_docx(str(path))
        elif suffix in {".xlsx", ".csv"}:
            units = parse_sheet(str(path))
        else:
            continue
        ctx = Context(document_id=path.name, storage_path=str(path), file_type=suffix.lstrip("."))
        ctx.chunks = chunk(path.name, units)
        enrich.run(ctx)
        for c in ctx.chunks:
            row = {
                "chunkId": f"{path.name}#{c.chunk_index}",
                "documentName": path.name,
                "page": c.page,
                "section": c.section,
                "sheet": c.sheet,
                "row": c.row,
                "text": c.text,
                "embedText": c.enriched_text,
            }
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
PY
```
