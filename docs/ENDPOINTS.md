# Endpoints

One row per route. Update it in the same PR that changes a route.

| Method and path | Who | Input | Output | Module |
| --- | --- | --- | --- | --- |
| POST `/api/auth/sign-in` | anyone, with limits: 5 attempts per IP and email and 30 per IP in any 15 minutes; a successful sign-in does not count (`withRateLimit`, in memory) | JSON `{email, password}` (contract `src/contracts/auth.dto.ts`): `email` trimmed, a valid address; `password` 1 to 200 characters, sent exactly as typed. Anything else, or a body that is not JSON, gives 400 `invalid_request` | 200 `{role}`, with the session in an HTTP-only cookie (`finthropic-session`, `SameSite=Lax`, `Secure` in production), never in the body. 401 `unauthenticated` with the same body for a wrong password, an unknown email, an invited person who has not set a password, and an account with no profile. 403 `forbidden` for a deactivated account, sent only after a correct password, with no cookie. 429 `rate_limited` with `Retry-After`. 500 `internal_error` when Supabase Auth fails or throttles the server | auth |
| POST `/api/auth/sign-out` | anyone (not behind `withAuth`, so an expired session can still clear its cookie) | none | 204 every time. Ends this device's session at Supabase Auth (other devices stay signed in) and removes the cookie | auth |
| GET `/api/health` | anyone | none | `{status, database: "skipped", checkedAt}` | health |
| GET `/api/health?deep=1` | anyone | `deep` is `0` or `1`; anything else gives 400 `invalid_request` | `{status, database: "ok"/"fail", checkedAt}`, 503 when the database does not answer | health |
| POST `/api/chat` | **OPEN AND TEMPORARY:** anyone, only where `CHAT_API_ENABLED=true` (a developer's machine). Off by default, so production answers 404. While the flag is on, search uses the admin client (skips Row Level Security, so index only synthetic files there); #110 replaces it with the signed-in person's client. Final rule: signed-in, consented users, when PBI-017 and PBI-018 wrap it in `withAuth` and `withRole` | JSON `{question, conversationId?}` (contract `src/contracts/chat.dto.ts`): `question` trimmed, 1 to 1000 characters; `conversationId` a uuid, ignored until PBI-030. Anything else, or a body that is not JSON, gives 400 `invalid_request`; unknown fields are dropped | `{text, citations: [{number, chunkId, documentName, page}], outcome: "answered"/"not_available", requestId}` (`page` is PDF page from 1 or `null` for non-paged files such as DOCX/XLSX/CSV); `not_available` (the fallback reply) has no citations. 404 `not_found` when the flag is off, 503 `ai_unavailable` when the AI provider fails or times out | chat |

**Temporary mock, local development only (ADR 0020):** with `MOCK_AUTH_ENABLED=true`, `POST /api/auth/sign-in` and `POST /api/auth/sign-out` are answered by `web/src/server/mock/` instead of the real routes above (a mock cookie, no Supabase session, no rate limit), and `POST /api/consent` and `GET /api/mock/reset` exist, so the screens can be clicked through without Supabase. The switch never works in a production build; with it off, the consent and reset routes answer 404. For now the mock forgets the acceptance at every sign-in, so the notice always shows. The consent route's shape is a proposal; its row below stays planned until #108.

**Temporary mock of the chat (same switch):** while it is on, `POST /api/chat` is answered by `web/src/server/mock/chatHandlers.ts` instead of the real route **To use the real one, set `MOCK_CHAT_ENABLED=false`** (sign-in and the other screens stay mocked; it also needs `CHAT_API_ENABLED=true`, the database and the AI key). Then history is empty, and opening a source, reopening or deleting a conversation and rating answer 501 `not_implemented`, because nothing real does them yet. It needs a mock session (401) that accepted the notice (403 `consent_required`). All its content is made up, and its history is kept in memory. A word **with `#` in front** picks the state, with or without Vietnamese accents, so an ordinary question never triggers one: `#table`, `#weather` (not available), `#stream`, `#broken` (breaks once, then Retry works), `#error` (503), `#maintenance` (404, switched off), `#refused` (a source that cannot be opened), `#expired` (401). A deactivated mock account gets 401 on its next request. Anything else gives a cited answer.

**Proposed for the chat screen, not agreed:**

| Route or field | Shape (contract in `web/src/contracts/`) | Status |
| --- | --- | --- |
| `POST /api/chat` reply | citations gain an optional `label`; `page` may be null (as on `main`, for files without pages) or left out; the reply gains optional `conversationId` | the v2 row below plans the first; the second is its open point (#147) |
| `POST /api/chat` streaming | `application/x-ndjson`, `{type:"delta",text}` then `{type:"done",answer}`; ending without `done` is a broken stream | proposal for PBI-028 |
| `GET`, `DELETE /api/conversations...` | `conversations.dto.ts` | planned below |
| `GET /api/conversations/:id` | `{id, title, turns: [{question, answer, rating}]}`, needed to reopen | new proposal |
| `GET /api/citations/:id` | `citations.dto.ts`: `{available:false}`, or the document name, place and passage | the shape is open below |
| `POST /api/ratings` | `{requestId, rating: "up"/"down"}`, 204 | new proposal; the `messages` table stores -1 or 1 |
| `GET`, `PATCH /api/account` | `{name, email, role}`; `PATCH` takes only `{name}`; the person comes from the session (`accounts.dto.ts`) | new proposal for the settings dialog; no issue yet |
| `POST`, `DELETE /api/account/avatar` | `POST` takes `{image}`: a JPEG, PNG or WebP data URL, at most 200 000 characters; both reply with the account, which gains `avatarUrl` (a data URL, a path on this site, or null) | new proposal. The real one must check the file's bytes. `profiles` has no column for a picture and there is no bucket, so it needs a migration and a decision on storage |
| `POST /api/account/password` | `{currentPassword, newPassword}` (new: 8 to 200, different), 204; 400 for a wrong current password | new proposal; the real one needs a rate limit and should end other sessions. The mock keeps changes in memory until a restart or `/api/mock/reset` |

**Temporary mock of the admin routes (same switch):** `web/src/server/mock/adminHandlers.ts` serves the document, user, roster and audit rows planned below, so the admin screens can be clicked through. Each needs a mock Admin (401, then 403). Data is made up and kept in memory. A batch sends names and sizes only: `uploadUrl` is null, so no file content leaves the browser. A file name containing `broken` fails once, then Retry works. A file is a duplicate when both its name and size match one already there. A deactivated mock account gets 403 at sign-in.

open: a signed upload URL can expire, and no route or field asks for a new one. Retry sends the file again to the same URL, which fails once it has expired (#128, #130; Backend 2 to answer).

**Proposed by the admin screens, not agreed** (contracts in `web/src/contracts/`): the exact fields in `documents.dto.ts`, `accounts.dto.ts` and `audit.dto.ts`; `GET /api/documents?versions=current|all`; `POST /api/documents/batches/:id/uploaded` and `GET /api/documents/batches/:id`; `POST /api/users/import/preview` and `POST /api/users/import` with `{csv}`. The unanswered questions screen has no route or contract until the Project Leader decides (it would show Admins members' question text).

Every route needs a permission test (who may call it, who may not).

## Shared conventions

These are the rules the existing code follows (`web/src/server/middlewares/withErrorHandler.ts`, `web/src/contracts/`, the chat controller). Every new route follows them. A line starting with "open:" is a decision the Project Leader still has to make; until then, follow the closest existing route.

- **Shapes live in one place.** Each request and response is one zod schema in `web/src/contracts/<name>.dto.ts` (ADR 0011). The route parses the request with it, and the frontend service parses the response with it. Unknown fields are dropped. A body or query that fails the schema gives 400 `invalid_request`.
- **Request id.** Every response carries the `x-request-id` header. A caller's id is kept when it matches `[A-Za-z0-9-]{1,64}`; otherwise the server makes a uuid. Error bodies repeat it as `requestId`, so a member can quote it.
- **Error body.** `{error, requestId}`, where `error` is a short snake_case code, never a sentence and never a stack trace. The screen chooses the words.
- **Error codes in use or planned in the issues.**

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_request` | the body, query or path fails its schema |
| 401 | `unauthenticated` | no session, or a deactivated account (#105, #106); at sign-in, a wrong email or password (#107) |
| 403 | `forbidden` | signed in, but the role may not call the route (#105, #128); at sign-in, a deactivated account after a correct password (#107) |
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
- **Session.** The browser holds the session in the HTTP-only `finthropic-session` cookie that sign-in sets; tests and scripts may send `Authorization: Bearer <access token>` instead, which wins when both are sent. `web/src/proxy.ts` refreshes the cookie before every page and API route (access tokens last an hour), and `withAuth` checks the token with Supabase Auth and the profile on every request, so a deactivated account is refused at once.
- **Who may call.** Every route except health, sign-in, sign-out and forgot password ends up wrapped as `withErrorHandler(withAuth(withRole([...])(handler)))`. The role and level always come from the session on the server, never from the request (PBI-017). Every route has a permission test (#113).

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
| POST `/api/users` | Admin | `{name, email, role}`; no self-registration | 201 with the new account and `Location: /api/users/<id>`; it is created `active` and an invitation email goes out; audit "create account". open: exact fields of the account | 400, 401, 403, 409 `conflict` for an email that already exists | accounts; `sequence-manage-accounts`; #105 |
| POST `/api/users/import` | Admin | an .xlsx or .csv roster. open: upload format and the preview and save steps (two calls in the diagram) | preview: rows marked new, existing or invalid; save: the accounts created | 400, 401, 403 | accounts; `sequence-manage-accounts`; PBI-031 (Should, no issue yet) |
| PATCH `/api/users/:id` | Admin | `{role}` or `{status: "deactivated" or "active"}` (#106, #237) | the updated account ("updated list" in the diagram; open: body); deactivating also ends the person's sessions; audit "role change", "deactivate" or "reactivated" | 400, 401, 403, 404, 409 for the Admin's own role or status or the last active Admin | accounts; `sequence-manage-accounts`; #106, #237 |
| POST `/api/users/:id/invitation` | Admin | path `id` | open: 200 or 202 and its body | 401, 403, 404, 409 when the account has signed in or is deactivated | accounts; #236 |
| GET `/api/audit` | Admin | query `actor`, `action`, `from`, `to`, `page`, `pageSize` | a page of `{id, actor, action, target, metadata, time}`, newest first; `actor` is null for the system | 400, 401, 403 | audit; `sequence-audit-log`; #134 |
| POST the consent route | signed-in | none (the person accepts the notice) | `consentAt` saved on the person's profile. open: path and response (#108, #109) | 401 | accounts; `sequence-sign-in`; #108 |
| POST `/api/auth/forgot-password` | anyone | `{email}` | the same reply whether or not the email has an account. open: status and body | 400, 429 | auth; `sequence-sign-in`; #238 |
