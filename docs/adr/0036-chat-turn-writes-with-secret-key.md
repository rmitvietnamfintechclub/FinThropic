# 0036 A member request may write a turn with the secret key

Status: accepted
Date: 2026-12-15   Decided by: Project Leader

## Context
ADR 0005 keeps `createAdminClient()` out of every member request path. Saving a chat turn (#400) needs an exception: a
member must not be able to write an answer with their own token, or they could plant a fake one in their history. So
`messages` has no insert policy, and only the server may write the question and its answer.

## Options
1. Give members an insert policy on `messages`. Any member could then write an "assistant" answer the AI never gave.
2. Let a member request use the secret key for exactly one narrow write: a database function no member token may run,
   given the user id of the server-verified session. The cost is one exception to ADR 0005 that reviews must check.

## Decision
Option 2. A member request may use the secret key only to call a `security invoker` function that only `service_role`
may execute, and only with the user id of the server-verified session, never one from the request. All reads in a
member request stay on `createUserClient(token)`, so Row Level Security still decides what a member sees.

The cases:
- `save_chat_turn` (migration `20261214064445_conversation_policies.sql`, #400): saves a question and its answer in one
  transaction, called from `POST /api/chat`.
- `record_consent` (migration `20261215061715_record_consent.sql`, #108): saves when a person first accepts the privacy
  notice, called from `POST /api/consent`. `profiles` has no update policy, so nobody changes their own profile.
- `rename_own_profile` (migration `20261222025007_rename_own_profile.sql`, #364): saves a person's own display name and
  no other column, called from `PATCH /api/account`. An update policy on `profiles` would let a member skip the API's
  rule for a name.
- `create_document_request` (migration `20261228105934_document_requests.sql`, #390): creates a member's request for a
  missing document from their own unanswered message, called from `POST /api/requests` (#391). An insert policy on
  `document_requests` would let a member make up the question and skip the audit log.
- `save_answer_telemetry` (migration `20261230020000_answer_telemetry.sql`, ADR 0046): saves numbers about one answer,
  called after the reply of `POST /api/chat`. It stores no user id, so it takes none.
- The audit log, the same idea: `audit_logs` has no policy at all, so no token can write or read it, and the server
  writes each event with the secret key and the actor from the verified session. It inserts into the table rather
  than calling a function, and today only Admin requests write it (ADR 0005 already allows those).

## Consequences
Members cannot forge an answer or an audit event, and history still reads with the member's token. Any other use of
`createAdminClient()` in a member request path still blocks the merge (ADR 0005) unless a new ADR records it. A review
of a new case checks that the function is `security invoker`, that `execute` is revoked from `public`, `anon` and
`authenticated` and granted to `service_role` only, and that the user id comes from the session.
