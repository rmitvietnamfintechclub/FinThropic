# Models

One row per table. Update it in the same PR that adds or changes a migration. Diagram: `docs/diagrams/er-diagram.drawio.svg`.

Migration: `supabase/migrations/0002_core_tables.sql` (PBI-002.2). Tests: `supabase/tests/database/00_core_tables.test.sql`.

| Table | Module that writes it | Purpose | Who may read it | Row Level Security |
| --- | --- | --- | --- | --- |
| profiles | accounts | one row per person, role and status | the person (own row), admins | on and forced; `profiles_select_own`: a signed-in person reads their own row (admin access comes with PBI-015). Nobody updates one with their own token: consent is saved with `record_consent` and a display name with `rename_own_profile(p_user_id, p_name)` (20261222025007, #364), which only the secret key may run |
| upload_batches | documents | one row per upload | admins | on and forced; no policy yet (deny) |
| documents | documents | one row per file, with version fields | members see `member` files, EBMB and admins see all, once `ready` | on and forced; `documents_select_by_level` (0005), see "Who can read which documents" |
| chunks | documents (written by the ingest worker) | searchable pieces of a document | same rule as its document | on and forced; `chunks_select_by_level` (0005): readable exactly when its document is |
| conversations | chat | one chat thread | its owner | on and forced (20261214064445, #400); `conversations_select_own`, `_update_own`, `_delete_own`: an active person reads, renames (the title only) and deletes their own. Nobody starts one with their own token: the chat route does, with `save_chat_turn` |
| messages | chat | questions, answers and monitoring numbers | the owner of the conversation; admins see the monitoring numbers | on and forced (20261214064445, #400); `messages_select_own`: an active person reads the messages of their own conversations, and only `id, conversation_id, role, content, citations, rating, created_at, outcome, request_id` (column privileges: the monitoring numbers, or `*`, give 42501; `outcome` and `request_id` were in the reply already, and reopening shows them, #401). Nobody writes, rates or deletes one with their own token, so nobody can forge an answer: the chat route saves each question and its answer in one transaction with `save_chat_turn(p_user_id, p_question, p_answer, p_citations, p_outcome, p_request_id, p_conversation_id?, p_title?)`, which only the secret key may run, and a rating with `rate_answer(p_user_id, p_request_id, p_rating)` (20261222065738, #495), the same way |
| document_requests | requests (#391) | a member asks the Admins for a missing document | the member who sent it, admins | on and forced (20261228105934, #390); `document_requests_select_own`: an active person reads their own; `document_requests_select_admin`: an active Admin reads all. Nobody writes one with their own token, so every step goes through the API and its audit log: `create_document_request(p_user_id, p_request_id, p_note)`, which only the secret key may run, creates it (ADR 0036); taking and closing use the secret key behind `withRole(["admin"])`. The API reads with the secret key too, scoped the same way in code (an Admin all, anyone else their own), because a member cannot read the requester's and Admin's names in `profiles`; a document the reader's level may not read is left out (#391) |
| answer_telemetry, answer_telemetry_calls | chat | how each question was answered, in ids, counts, scores and times ([ADR 0046](adr/0046-answer-telemetry.md)) | nobody with a signed-in token | on and forced; no policy (deny). Written by `save_answer_telemetry` with the secret key, only while `CHAT_TELEMETRY_ENABLED` is `true` |
| audit_logs | audit | who did what, to what, when | admins | on and forced; no policy yet (deny) |

"Who may read it" is the intended rule; until its policy lands, Row Level Security denies every request made with a user token. The ingest worker, admin jobs and the chat route's `save_chat_turn` use the secret key, which bypasses Row Level Security (ADR 0005; the chat route's exception is ADR 0036). Policies: `supabase/migrations/0003_rls.sql`. Tests: `supabase/tests/database/01_rls_enabled.test.sql` (on, forced, only the expected policies) and `02_anon_sees_nothing.test.sql` (no session sees nothing; a signed-in person sees only their own profile).

Rules: a table is written only by the module that owns it (`ARCHITECTURE.md`, backend table). Every table has Row Level Security on, and every policy has a pgTAP test in `supabase/tests/`. Migrations are forward only.

## Who can read which documents

Each document has an `access_level`, chosen by the admin who uploads it: `member` (every club member) or `ebmb` (the executive board only). New documents default to `ebmb`, so a forgotten choice hides a file instead of leaking it.

| Reader | Reading level | `member` documents | `ebmb` documents | Not `ready` yet (uploading, processing, failed) |
| --- | --- | --- | --- | --- |
| Member (role `member`, active) | `member` | yes | **no** | no |
| EBMB member (role `ebmb`, active) | `ebmb` | yes | yes | no |
| Admin (role `admin`, active) | `ebmb` | yes | yes | no (admin screens use the admin client) |
| Deactivated account, no profile, or not signed in | none | no | no | no |

- The level comes from the person's own `profiles` row on the server (`current_user_level()`), never from the request, so sending `level: "ebmb"` changes nothing (PBI-017).
- A chunk is readable exactly when its document is, so search results, citations and direct reads all follow the same rule.
- The rule is written once, as Row Level Security in `supabase/migrations/0005_read_by_level.sql`. Search functions are `security invoker` and hold no level logic of their own, so keyword search (`search_chunks_keyword`, 0006) and vector search apply it inside the same query.
- Admin jobs, the ingest worker and the evaluation runner use the secret key, which bypasses the rule (ADR 0005); keyword search still returns only `ready` documents for them.
- Tests: `supabase/tests/database/05_read_by_level.test.sql` (the table above) and `04_search_keyword.test.sql` (AC3: a Member's search never returns an EBMB chunk).

## Fields and constraints

| Table | Fields | Constraints |
| --- | --- | --- |
| profiles | user_id (primary key), name, email, role, status, semester, consent_at (null until consent), created_at | user_id references `auth.users`, on delete cascade; email unique ignoring case; role in member, ebmb, admin (default member); status in active, deactivated (default active) |
| upload_batches | id, uploaded_by, done_count, failed_count, created_at | uploaded_by references profiles, on delete restrict; counts not negative |
| documents | id, name, file_type, storage_path, access_level, owner, status, error, content_hash, processing_started_at, batch_id, created_at, academic_year, effective_date, supersedes_id, is_current | storage_path unique (Storage object key or [Drive revision marker](adr/0038-drive-index.md)); file_type in pdf, docx, xlsx, csv; access_level in member, ebmb (default ebmb); status in uploading, processing, ready, failed; processing_started_at (UTC timestamp while locked in `processing`, null when released; locks older than `PROCESSING_LOCK_TIMEOUT_SECONDS` are reclaimable atomically via `acquire_processing_lock`, #300); owner references profiles, on delete restrict; batch_id references upload_batches, on delete restrict (null outside a batch); supersedes_id references documents, on delete set null, never itself; is_current turns false by trigger when a document that supersedes this one becomes ready, and true again if that one is deleted ([ADR 0045](adr/0045-document-versions.md)) |
| chunks | id, document_id, chunk_index, page, section, sheet, row, text, text_hash, embedding vector(768), fts, fts_unaccent, embedding_model, pipeline_version | document_id references documents, on delete cascade; (document_id, chunk_index) unique; chunk_index not negative; page and row from 1; fts (English) and fts_unaccent (accents removed, for Vietnamese) generated by Postgres; text_hash = SHA-256 of the normalised text, the same in two files holding the same passage (ADR 0034) |
| conversations | id, user_id, title, created_at, updated_at | user_id references `auth.users`, on delete cascade |
| messages | id, conversation_id, role, content, citations, rating, created_at, outcome, request_id, top_score, retrieved_chunk_ids, tokens_in, tokens_out, cost_usd, duration_ms | conversation_id references conversations, on delete cascade; role in user, assistant; citations a JSON array; rating -1 or 1; outcome answered or not_available; request_id (the answer's reply, null on questions) letters, digits and `-`, up to 64, not unique; usage numbers not negative; retrieved_chunk_ids has no foreign key so the log outlives a re-index |
| document_requests | id, requester, message_id, question, note, asked_at, created_at, status, handler, taken_at, document_id, reason, closed_at | requester references profiles, on delete cascade; message_id (the answer without information) unique, so one request per answer, references messages, on delete set null; question (a copy) 1 to 1000 characters; note and reason null or 1 to 500; asked_at is when the question was asked, created_at when the request was sent; status in open, taken, done, rejected (default open); handler references profiles, on delete restrict; document_id references documents, on delete set null. `document_requests_state_check`: open has no handler, time taken or result; taken has a handler and taken_at; done and rejected also have a reason and closed_at; rejected has no document. A done request can lose its document later, so the API must ask for one on closing |
| answer_telemetry | id, created_at, request_id, pipeline_version, prompt_version, outcome, failed_step, error_kind, retrieved_count, candidate_count, used_count, citation_count, top_score, candidate_chunk_ids, candidate_document_ids, candidate_scores, used_chunk_ids, used_document_ids, used_scores, used_rerank_scores, search_ms, rerank_ms, answer_ms, total_ms | request_id as in messages, not unique; outcome in answered, not_available, failed, cancelled; error_kind in timeout, provider, internal; every other text column accepts a code name only; the arrays of one group have the same length and order, and no foreign key, so a row outlives a re-index |
| answer_telemetry_calls | telemetry_id, position, operation, model, status, duration_ms, input_tokens, output_tokens, cost_usd | telemetry_id references answer_telemetry, on delete cascade; operation in embed, rewrite, rerank, answer; status in ok, timeout, failed, cancelled, unfinished; tokens and cost null when unknown |
| audit_logs | id, actor, action, target, metadata, time | actor has no foreign key so the log outlives the account (null means the system) |

Storage buckets, both private: `documents` holds the club's files, and no user token reaches it (`20261210130229_documents_bucket.sql`). `avatars` holds profile pictures (#365, `20261224193307_avatars_bucket.sql`): one object per person, named their user id; JPEG, PNG or WebP, at most 150,000 bytes. The policy `avatars_own_picture` lets an active person read, add, replace and remove their own and nobody else's, an Admin included. A deactivated account's picture is kept but not readable. Deleting an auth user does not delete their picture: remove it from the bucket too. Tests: `08_documents_bucket.test.sql`, `15_avatars_bucket.test.sql`.

Indexes: `documents(status)`, `documents(content_hash)`, `messages(conversation_id, created_at)`, `conversations(user_id, updated_at desc)`, `document_requests(requester, created_at desc)`, `audit_logs(time)`, GIN on `chunks.fts` and `chunks.fts_unaccent`, `chunks(text_hash)`. `chunks(document_id)` is served by the unique index on `(document_id, chunk_index)`. No vector index yet: PBI-020 decides by benchmark.

View `audit_events` (module: audit, `supabase/migrations/20261208062711_audit_events_view.sql`): every `audit_logs` row, one row per event, plus `actor_name` and `actor_role` from the actor's profile and, for an `account.*` event, `target_email` from the profile of the account it was done to (each null when there is no such profile). `GET /api/audit` filters and pages it. It is `security_invoker`, so Row Level Security on `audit_logs` still applies, and `anon` and `authenticated` have no select on it: only the secret key reads it (ADR 0005). Tests: `supabase/tests/database/07_audit_events.test.sql`.

Retention (`supabase/migrations/20261220170926_delete_expired_chat_history.sql`, #328): the privacy notice promises 6 months for conversations and the numbers about each answer. Every night at 20:00 UTC (03:00 in Vietnam), pg_cron runs `delete_expired_chat_history()` as `postgres`. It deletes each message 6 months after its `created_at`, with its rating and monitoring numbers, then each conversation older than 6 months (`created_at` and `updated_at`) that has no messages left. A conversation that loses any message has lost its first question, so its title becomes "Earlier conversation", and its `updated_at` stays as it was. Nobody else may run the function, not even the secret key. `profiles`, `documents` and `audit_logs` are not touched. Tests: `supabase/tests/database/11_delete_expired_chat_history.test.sql`. A document request keeps a copy of a question, so `delete_expired_document_requests()` (`20261228105934_document_requests.sql`, #390) deletes each one 6 months after it was sent (`created_at`), whatever its status, every night at 20:10 UTC. Tests: `16_document_requests.test.sql`.

`answer_telemetry` follows the same 6 months: `delete_expired_answer_telemetry()` deletes older rows with their calls every night at 20:20 UTC (`supabase/migrations/20261230020000_answer_telemetry.sql`). Tests: `supabase/tests/database/18_answer_telemetry.test.sql`.

Audit action keys (`audit_logs.action`, written through `auditService.record`, one event per action): `document.upload` (target the file name, or "N files" with `metadata.files` for a batch), `document.delete` and `document.reclassify` (target the file name), `account.create`, `account.change_role`, `account.deactivate`, `account.reactivate` and `account.resend_invitation` (target the account's user id). The route sends the contract's name for each (`web/src/server/modules/audit/constants/audit.constants.ts`).

## Shared shapes that are not tables

Three shapes cross from one role to another without a database table. They follow the same rule as the tables: change the shape, its code and this section in one PR.

### Parser output, for citations (ingest worker)

Code: `ingest/models/chunk.py`. The parser turns a file into units, the chunker cuts units into chunks, and the store step writes chunks to `chunks`.

| Shape | Fields |
| --- | --- |
| `Page` (PDF) | `number` (the real page index from 1, never the number printed on the slide), `text`, `image_count` |
| `Section` (DOCX section or spreadsheet block) | `number` (reading order from 1), `text`, `heading_path` (DOCX), `sheet` (XLSX sheet name), `row` (first data row of the block), `header` (spreadsheet block: the label and header lines that `text` starts with; the chunker repeats them in every chunk), `image_count` |
| `Chunk` (one row of `chunks`) | `document_id`, `chunk_index`, `text`, `page`, `section`, `sheet`, `row`, `text_hash`, `embedding`, `embedding_model`, `pipeline_version` |

Where a citation points, per file type:

| File type | Filled | Empty |
| --- | --- | --- |
| PDF | `page` | `section`, `sheet`, `row` |
| DOCX | `section` (heading path) | `page`, `sheet`, `row` |
| XLSX | `sheet`, `row` (first data row of the block) | `page`, `section` |
| CSV | `row` | `page`, `section`, `sheet` |

The chunk text of a spreadsheet block starts with `[<sheet or CSV>, rows <first>-<last>]` and the header row, so the last row of the range is in the text. open: a `row_end` column, so a citation can show the range without reading the text (asked on #251).

### Answering pipeline (chat module)

Code: `web/src/server/modules/chat/rag/types.ts` (`RagContext`, `RagStep`) and `pipeline.ts`. Each step reads the context and returns it with its own fields added.

| Direction | Fields |
| --- | --- |
| In | `question`; `history`: last `REWRITE_HISTORY_TURNS` turns (`{role: "user" or "assistant", text}`) loaded by the server from `messages` for follow-up rewriting and bilingual expansion (#147) |
| Added on the way | `rewritten` (follow-up made standalone), `questionEmbedding`, `vectorMatches`: `{chunkId, documentId?, documentName, text, page, section?, sheet?, row?, rowEnd?, score}` (`documentId` is the parent document id when available, so same-named documents keep distinct section identities, #457; `page` is `number \| null`, `null` for non-paged files; `section`, `sheet` and `row` come from `0013`/`0014`), `keywordMatches`: `{chunkId, documentId?, documentName, text, page, section?, sheet?, row?, rowEnd?, keywordRank}`, `chunks`: up to 6 passages after reranking `{chunkId, documentId?, documentName, text, page, section?, sheet?, row?, rowEnd?, score}` where `score` is the cosine similarity (higher is closer, `0` for keyword-only matches, never the RRF score; the reranker can change the order and selection without changing cosine scores), `timings` per step |
| Out | `answer` (with any out-of-range `[n]` citation markers stripped by `checkCitations`, #88, then valid markers merged by document section and renumbered without gaps, #457); `citations`: `{number, chunkId, documentName, page, label?, section?, sheet?, row?}` (`page` is `number \| null`, `label` formatted per file type by `buildCitation`, #87), where `number` is the `[n]` marker and each entry points at the first-cited representative chunk for its document section key; `answerBlocks`: `{kind, text, noSource}[]` produced by `checkCitations` (#89), marking uncited fact-bearing paragraphs, list items, and table rows with `noSource: true` while keeping the text in `answer`; `outcome`: `answered` or `not_available` (the fallback reply, never with citations) |

The chat controller turns the result into `ChatAnswerDto` (`web/src/contracts/chat.dto.ts`). Tests replace the AI provider with the fakes in `web/src/server/ai/adapters/fake.ts` (`fakeEmbedder`, `fakeWordEmbedder`, `fakeLanguageModel`, `fakeReranker`). On the wire, `chat.dto.ts` carries `label`, `section`, `sheet` and `row` alongside `page` (#87), plus an optional `conversationId` (proposed for the chat screen, see `ENDPOINTS.md`; the pipeline does not send `conversationId` yet). `conversations.dto.ts` and `citations.dto.ts` are proposals too. open: a fake for the whole pipeline, so the chat screens can be tested without the steps.

### Evaluation files

Real question sets of PBI-012 (`fixtures/private/eval/`), chunks, caches and results stay in `fixtures/private/eval/`, which git ignores; the full runner lives in `web/src/server/eval/` (alongside the smoke retrieval runner in `web/src/server/eval/retrieval/`), and only synthetic `example/` files are committed (`web/src/server/eval/example/` and `web/src/server/eval/retrieval/example/`). The 20 hold-out questions are never in the repository: only `eval/holdout.sha256` is (#96, #99).

The repository is public, so the root `eval/` folder holds only outputs with no question text, chunk text or document names: `holdout.sha256`, `baseline.json` (aggregate numbers only, see below) and the benchmark reports in `benchmarks/`. A per-question results file names the club document of every hit, so results files stay in `fixtures/private/eval/results/`. The same goes for the EBMB approval record (`fixtures/private/eval/APPROVAL.md`) and the support labels. The synthetic prompt-injection documents of #97 are committed in `fixtures/public/injection/`.

Every eval input uses one `camelCase` JSONL schema:

| File | One line or one object | Used by |
| --- | --- | --- |
| Tuning / no-answer questions, JSONL (`fixtures/private/eval/tuning/questions.jsonl`, `no-answer/questions.jsonl`, `tuning/followups.jsonl`) | `{id, question, gold, history?, language?, typedWithoutDiacritics?, expectedAnswer?, expectedFacts?}`; `history` is `[{role: "user" \| "assistant", text}]` (prior turns for follow-up evaluation); `gold` is `{documentName, page \| section \| sheet + row}`, or `null` for a no-answer question | the full eval runner (`web/src/server/eval/inputs.ts`, #100, #148) and retrieval smoke eval (page subset) |
| Chunks (full eval), JSONL (`fixtures/private/eval/chunks.jsonl`) | `{chunkId, documentName, text, embedText?, page?, section?, sheet?, row?, rowEnd?}` (at least one of `page`, `section`, or `row`; `page` is a 1-based positive integer for PDFs) | the full eval runner (`web/src/server/eval/inputs.ts`, #100) |
| Chunks (retrieval smoke eval), JSONL (`fixtures/private/eval/retrieval-chunks.jsonl`) | `{chunkId, documentName, page, text}` (`page` is a required 1-based positive integer; PDF/page-only rows) | the retrieval smoke eval (`web/src/server/eval/retrieval/inputs.ts`) |
| Retrieval results, JSON | `kind: "retrieval-smoke-eval"`, `commit` (full id), `dirty` (local changes), `createdAt` (ISO 8601 UTC), `embedder`, `model`, `inputs`, `embeddings` (cache numbers), `chunkCount`, `questionCount`, `ranking` (`answerableCount`, `recallAt`, `mrr`), `top1` (spread of top-1 similarity for answerable and no-answer questions, best cutoff), `questions` (per question: `id`, `gold`, `answerable`, `firstHitRank`, `top1Similarity`, `top`) | written to `fixtures/private/eval/results/retrieval-<first 12 characters of the commit>.json` unless `--out` is given |
| Baseline, JSON | `kind: "pipeline-eval-baseline"`, `commit`, `dirty`, `createdAt`, `mode`, `promptVersion`, `models`, `embeddings`, `chunkCount`, `questionCount`, `answerableCount`, `noAnswerCount`, `top1` (`answerable`, `noAnswer`, `bestCutoff`), `metrics` (same aggregate object as `pipeline-eval`), `languageBreakdown` (`en`, `viWithDiacritics`, `viWithoutDiacritics`), `latencyMs` (`min`, `median`, `p95`, `max`); no `inputs` or `questions` array, so no document name | derived from `pipeline-eval` via `bun run eval:baseline` and committed as `eval/baseline.json` by #120; later runs compare aggregate metrics against it via `bun run eval:compare` (#121 to #123, #151) |
| Pipeline eval results, JSON | `kind: "pipeline-eval"`, `commit`, `dirty`, `createdAt`, `mode` (`fake` or `gateway`), `promptVersion`, `models`, `inputs`, `embeddings`, `chunkCount`, `questionCount`, `answerableCount`, `noAnswerCount`, `rewriteEnabled`, `rewriteStats` (`rewrittenCount`, `totalModelCalls`, `rewriteModelCalls`, `generateModelCalls`, `totalRewriteMs`, `avgRewriteMs`, `totalDurationMs`, `avgDurationMs`), `metrics` (`correctAnswers`, `correctCitations`, `correctFallbacks`, `ranking` (`@1`, `@5`, `@6`, `mrr`), `keywordZeroResultRate`, `faithfulness`), `questions` (`rewritten`, `rewrittenQuestion`, `modelCalls`, `rewriteModelCalls`, `generateModelCalls`, `rewriteLatencyMs`, `totalLatencyMs`, `firstHitRank`, `vectorHitRank`, `keywordHitRank`, `outcome`, `answer`, `citations`, `retrievedChunks`, `manualCorrect`, `faithfulnessReview`, `scores`, `timings`) | written to `fixtures/private/eval/results/<first 12 characters of the commit>.json` (auto-suffixed `-2.json`, `-3.json`, ... on reruns unless `--force` or `--out` is passed, #100–#101) and compared via `bun run eval:compare` (#102) |
