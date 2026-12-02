# Endpoints

One row per route. Update it in the same PR that changes a route.

| Method and path | Who | Input | Output | Module |
| --- | --- | --- | --- | --- |
| GET `/api/health` | anyone | none | `{status, database: "skipped", checkedAt}` | health |
| GET `/api/health?deep=1` | anyone | `deep` is `0` or `1`; anything else gives 400 `invalid_request` | `{status, database: "ok"/"fail", checkedAt}`, 503 when the database does not answer | health |
| POST `/api/chat` | **OPEN AND TEMPORARY:** anyone, only where `CHAT_API_ENABLED=true` (a developer's machine). Off by default, so production answers 404. While the flag is on, search uses the admin client (skips Row Level Security, so index only synthetic files there); #110 replaces it with the signed-in person's client. Final rule: signed-in, consented users, when PBI-017 and PBI-018 wrap it in `withAuth` and `withRole` | JSON `{question, conversationId?}` (contract `src/contracts/chat.dto.ts`): `question` trimmed, 1 to 1000 characters; `conversationId` a uuid, ignored until PBI-030. Anything else, or a body that is not JSON, gives 400 `invalid_request`; unknown fields are dropped | `{text, citations: [{number, chunkId, documentName, page}], outcome: "answered"/"not_available", requestId}` (`page` is PDF page from 1 or `null` for non-paged files such as DOCX/XLSX/CSV); `not_available` (the fallback reply) has no citations. 404 `not_found` when the flag is off, 503 `ai_unavailable` when the AI provider fails or times out | chat |
| POST `/api/users` | Admin (`withAuth`, `withRole(["admin"])`). A guest gets 401 `unauthenticated`, a member or EBMB 403 `forbidden`, and no account is made | JSON `{name, email, role, semester?}` (contract `src/contracts/users.dto.ts`): `name` trimmed, 1 to 80 characters; `email` trimmed and lowercased, a valid address; `role` is `member`, `ebmb` or `admin`; `semester` optional, the year and A, B or C (`2026C`; `2026c` is read as `2026C`; left out, `null` or `""` mean none). Anything else, or a body that is not JSON, gives 400 `invalid_request`; unknown fields are dropped, so a status or id cannot be set | 201 `{id, name, email, role, status: "active", semester, lastSignInAt: null, createdAt}` with `Location: /api/users/<id>`. Supabase Auth emails the person an invitation link to set a password; audit `account.create` (actor, new user id, role). 409 `conflict` when the email already has an account. If any step after creating the auth user fails, the user is deleted again and the answer is 500 `internal_error` | accounts |

Every route needs a permission test (who may call it, who may not).

## Shared conventions

These are the rules the existing code follows (`web/src/server/middlewares/withErrorHandler.ts`, `web/src/contracts/`, the chat controller). Every new route follows them. A line starting with "open:" is a decision the Project Leader still has to make; until then, follow the closest existing route.

- **Shapes live in one place.** Each request and response is one zod schema in `web/src/contracts/<name>.dto.ts` (ADR 0011). The route parses the request with it, and the frontend service parses the response with it. Unknown fields are dropped. A body or query that fails the schema gives 400 `invalid_request`.
- **Request id.** Every response carries the `x-request-id` header. A caller's id is kept when it matches `[A-Za-z0-9-]{1,64}`; otherwise the server makes a uuid. Error bodies repeat it as `requestId`, so a member can quote it.
- **Error body.** `{error, requestId}`, where `error` is a short snake_case code, never a sentence and never a stack trace. The screen chooses the words. The fail-closed stubs of `withAuth`, `withRole` and `withRateLimit` also send `detail` (the stub's name) with 501 `not_implemented`.
- **Error codes in use or planned in the issues.**

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_request` | the body, query or path fails its schema |
| 401 | `unauthenticated` | no session, or a deactivated account (#105, #106) |
| 403 | `forbidden` | signed in, but the role may not call the route (#105, #128) |
| 403 | `consent_required` | chat before the privacy notice is accepted (#108) |
| 404 | `not_found` | unknown id, or a route switched off by a flag |
| 409 | `conflict` | the action does not fit the current state, or the resource already exists (an email already used, #105): invitation for an active account (#236), retry of a file that is not `failed` (#130), the last active Admin (#237) |
| 429 | `rate_limited` | too many requests (sign-in, forgot password, chat; #107, #238); the response carries `Retry-After` in seconds |
| 500 | `internal_error` | anything unexpected (logged with the request id) |
| 501 | `not_implemented` | a fail-closed stub that is not built yet |
| 503 | `ai_unavailable` | the AI provider failed or timed out |

- **Success codes.** 200 with a body; 201 with the created resource in the body when a `POST` creates something (`POST /api/users`, `POST /api/documents/batches`), plus a `Location` header when the new resource has its own URL (`/api/users/:id`); 202 when work is queued for the worker (retry); 204 with no body after a delete (`docs/diagrams/sequence-*`).
- **Size limits.** Files never pass through our server (they go to Storage with signed URLs), so a batch over the limits (more than 20 files, or a file over 20 MB) is a 400 `invalid_request`, not a 413. The limits live in the batch schema in `src/contracts/`, so the screen checks them with the same schema before it sends.
- **Names.** JSON fields and query parameters are camelCase (`conversationId`, `documentName`, `requestId`, `accessLevel`); the database stays snake_case and only the module maps between them. Paths are lowercase plural nouns (`/api/users/:id`).
- **Ids.** Every id on the wire is a uuid string, checked with `z.uuid()`.
- **Times.** ISO 8601 strings in UTC with a `Z`, as `new Date().toISOString()` gives (`checkedAt`, `createdAt`). Dates without a time (`effectiveDate`) are `YYYY-MM-DD`.
- **Enums.** Lowercase strings, the same values as the database checks in `docs/MODELS.md`: role `member`, `ebmb`, `admin`; account status `active`, `deactivated`; document status `uploading`, `processing`, `ready`, `failed`; access level `member`, `ebmb`; file type `pdf`, `docx`, `xlsx`, `csv`; answer outcome `answered`, `not_available`.
- **Missing values.** An optional input is left out, not sent as `null` (`conversationId`). An output field that has no value is `null` (for example `consentAt` before consent).
- **Lists.** Filters are query parameters named after the field (`role`, `status`, `actor`, `action`); a text search is `search`; a date range is `from` and `to`. Lists are newest first unless the route says otherwise. Every list route is paged the same way: query `page` (from 1, default 1) and `pageSize` (default 20, at most 100; anything else is 400 `invalid_request`), reply `{items, page, pageSize, total}`. On the server this is one Supabase `.range()` call with `count: "exact"`.
- **Who may call.** Every route except health, sign-in and forgot password ends up wrapped as `withErrorHandler(withAuth(withRole([...])(handler)))`. The role and level always come from the session on the server, never from the request (PBI-017). Every route has a permission test (#113).

## Planned (proposal Appendix C, plus routes the wireframes need)

Each row moves to the table above, with its exact schema, in the PR that builds it. The shapes below are what the issues and sequence diagrams already say; "open:" marks what they leave unsaid. "Admin" means `withAuth` plus `withRole(["admin"])`; non-Admin callers get 403 and guests 401.

| Method and path | Who | Input | Output | Errors | Module, diagram, issue |
| --- | --- | --- | --- | --- | --- |
| POST `/api/chat` (v2, the final form) | signed-in, consented, active | `{question, conversationId?}` as today; the server loads the earlier turns of that conversation from `messages`, never from the browser (#147) | as today, plus a citation per file type: `{number, chunkId, documentName, label, page?, section?, sheet?, row?}`. `page` for PDF, `section` (heading path) for DOCX, `sheet` and `row` (first data row) for XLSX, `row` only for CSV; `label` is the text the screen shows, for example "page 3", "section 3.2 Budget", "sheet Events, rows 4 to 9" (#87). open: return `conversationId` when the server creates the conversation on the first question (#147) | 400, 401, 403 `consent_required` (#108), 429, 503 `ai_unavailable` | chat; `sequence-ask-question`; #87, #108, #110, #147 |
| GET `/api/conversations` | signed-in, own conversations only | `page`, `pageSize` | the caller's conversations with titles and dates (`id`, `title`, `updatedAt` from the `conversations` table), newest first | 401 | chat; `sequence-conversations`; PBI-029 (no issue yet) |
| DELETE `/api/conversations/:id` | signed-in, own conversations only | path `id` (uuid) | 204, no body; the messages go with it | 401; 404 for an id that is not the caller's (Row Level Security hides it) | chat; `sequence-conversations`; PBI-029 |
| GET `/api/citations/:id` | signed-in, level re-checked now | path `id`: the citation's `chunkId` | allowed: the document name and the cited place (page, section, or sheet and rows) with a signed URL that expires within minutes. open: page text, signed URL or both (#112 allows either; #117 open point). Refused or deleted: `{available: false}` only, never a name or a page (#112) | 400, 401 | documents; `sequence-open-citation`; #112, #116, #117 |
| POST `/api/documents/batches` | Admin | the access level and, per file, its name, type and size: 1 to 20 files, each up to 20 MB, type pdf, docx, xlsx or csv. open: exact field names, and where `academicYear` or `effectiveDate` and `supersedesId` are sent (#135 requires one at upload) | 201 with one signed upload URL per file, with its document id and the batch id; the rows start as `uploading`. open: exact field names | 400, 401, 403 | documents; `sequence-upload-index`; #128, #135 |
| open: the "upload done" call (`markUploaded(batch)`) | Admin | open: path and body | the documents move to `processing` and the worker starts (#129) | 401, 403, 404 | documents; `sequence-upload-index`; #129 |
| GET `/api/documents` | Admin | `page`, `pageSize`. open: filters `status`, `accessLevel`, `search` | every document with its access level, status, owner and error, so the screen can delete, reclassify or retry it (#136). open: exact fields, from the `documents` table in `MODELS.md` | 401, 403 | documents; `sequence-upload-index`; #136 |
| PATCH `/api/documents/:id` | Admin | `{accessLevel}` (#133). open: whether version fields (#135) also change here | 200 with the updated document; search follows within a minute; audit "level change" | 400, 401, 403, 404 | documents; `sequence-delete-reclassify`; #133 |
| DELETE `/api/documents/:id` | Admin | path `id` | 204, no body; chunks, file and row go, the audit event stays | 401, 403, 404 | documents; `sequence-delete-reclassify`; #132 |
| POST `/api/documents/:id/retry` | Admin | path `id` | 202, the document is `processing` again | 401, 403, 404, 409 when the status is not `failed` | documents; `sequence-retry-document`; #130 |
| GET `/api/users` | Admin | query `search` (name or email, any case), `role`, `status`, `page`, `pageSize`; a bad value gives 400 | list of `{id, name, email, role, status, lastSignInAt}`, never password data | 400, 401, 403 | accounts; `sequence-manage-accounts`; #246 |
| POST `/api/users/import` | Admin | an .xlsx or .csv roster. open: upload format and the preview and save steps (two calls in the diagram) | preview: rows marked new, existing or invalid; save: the accounts created | 400, 401, 403 | accounts; `sequence-manage-accounts`; PBI-031 (Should, no issue yet) |
| PATCH `/api/users/:id` | Admin | `{role}` or `{status: "deactivated" or "active"}` (#106, #237) | the updated account ("updated list" in the diagram; open: body); deactivating also ends the person's sessions; audit "role change", "deactivate" or "reactivated" | 400, 401, 403, 404, 409 for the Admin's own role or status or the last active Admin | accounts; `sequence-manage-accounts`; #106, #237 |
| POST `/api/users/:id/invitation` | Admin | path `id` | open: 200 or 202 and its body | 401, 403, 404, 409 when the account has signed in or is deactivated | accounts; #236 |
| GET `/api/audit` | Admin | query `actor`, `action`, `from`, `to`, `page`, `pageSize` | a page of `{id, actor, action, target, metadata, time}`, newest first; `actor` is null for the system | 400, 401, 403 | audit; `sequence-audit-log`; #134 |
| POST the consent route | signed-in | none (the person accepts the notice) | `consentAt` saved on the person's profile. open: path and response (#108, #109) | 401 | accounts; `sequence-sign-in`; #108 |
| Sign-in and sign-out | anyone (sign-in), signed-in (sign-out) | email and password | a session cookie; one generic error that never says whether the email exists. open: the diagram has the browser call Supabase Auth directly, #107 plans routes under `web/src/app/api/auth/`; choose one | 400, 401, 429 | auth; `sequence-sign-in`; #107, #125 |
| POST `/api/auth/forgot-password` | anyone | `{email}` | the same reply whether or not the email has an account. open: status and body | 400, 429 | auth; `sequence-sign-in`; #238 |
