-- 20261230020000_answer_telemetry.sql
-- Numbers about how each question was answered, so a wrong or slow answer can be
-- traced to one step (ADR 0046). Never the question, the answer, a passage, a
-- document name or a person.
--
-- The column types are the guard: ids are uuid, numbers are numbers, and every
-- text column has a check that only a code name passes. Free text cannot be stored.
--
-- Written only while CHAT_TELEMETRY_ENABLED is "true" (off by default). Undo:
-- docs/OPERATIONS.md, "Answer telemetry".

-- answer_telemetry ------------------------------------------------------------------
-- One row per question that reached the answering pipeline, failed ones included
-- (messages has a row only when an answer was saved).
create table public.answer_telemetry (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),
  -- The reply's request id. Not unique: a caller may send their own.
  request_id              text not null,
  pipeline_version        text not null,
  prompt_version          text not null,
  outcome                 text not null,
  -- Where and how it failed. Null when it did not.
  failed_step             text,
  error_kind              text,
  -- Distinct passages: found by vector search, left after fusion, given to the
  -- answer model, cited in the answer.
  retrieved_count         integer not null,
  candidate_count         integer not null,
  used_count              integer not null,
  citation_count          integer not null,
  -- The best cosine similarity, the number the relevance threshold reads.
  top_score               double precision,
  -- Arrays with the same length and order. No foreign keys: the row must outlive
  -- a re-index. A score of 0 means only keyword search found the passage.
  candidate_chunk_ids     uuid[] not null default '{}',
  candidate_document_ids  uuid[] not null default '{}',
  candidate_scores        double precision[] not null default '{}',
  used_chunk_ids          uuid[] not null default '{}',
  used_document_ids       uuid[] not null default '{}',
  used_scores             double precision[] not null default '{}',
  -- Null when the reranker did not decide the order.
  used_rerank_scores      double precision[],
  search_ms               integer,
  rerank_ms               integer,
  answer_ms               integer,
  total_ms                integer not null,
  constraint answer_telemetry_request_id_check
    check (request_id ~ '^[A-Za-z0-9-]{1,64}$'),
  constraint answer_telemetry_versions_check
    check (pipeline_version ~ '^[a-z0-9.@-]{1,64}$' and prompt_version ~ '^[a-z0-9.@-]{1,64}$'),
  constraint answer_telemetry_outcome_check
    check (outcome in ('answered', 'not_available', 'failed', 'cancelled')),
  constraint answer_telemetry_failed_step_check
    check (failed_step ~ '^[A-Za-z]{1,32}$'),
  constraint answer_telemetry_error_kind_check
    check (error_kind in ('timeout', 'provider', 'internal')),
  constraint answer_telemetry_counts_check
    check (least(retrieved_count, candidate_count, used_count, citation_count) >= 0),
  constraint answer_telemetry_times_check
    check (least(search_ms, rerank_ms, answer_ms, total_ms) >= 0),
  constraint answer_telemetry_candidates_check
    check (cardinality(candidate_chunk_ids) = cardinality(candidate_document_ids)
       and cardinality(candidate_chunk_ids) = cardinality(candidate_scores)),
  constraint answer_telemetry_used_check
    check (cardinality(used_chunk_ids) = cardinality(used_document_ids)
       and cardinality(used_chunk_ids) = cardinality(used_scores)
       and cardinality(used_chunk_ids) = cardinality(used_rerank_scores))
);

create index answer_telemetry_created_at_idx on public.answer_telemetry (created_at);

-- answer_telemetry_calls ------------------------------------------------------------
-- One row per call to an AI model. A second "answer" call is the fallback model or
-- a retry after a rewrite.
create table public.answer_telemetry_calls (
  telemetry_id   uuid not null references public.answer_telemetry (id) on delete cascade,
  position       smallint not null,
  operation      text not null,
  model          text not null,
  -- unfinished: the step stopped waiting before the call ended.
  status         text not null,
  duration_ms    integer not null,
  -- Null when the provider did not say.
  input_tokens   integer,
  output_tokens  integer,
  -- An estimate from the list price. Null when the model's price is not known.
  cost_usd       numeric(12, 8),
  primary key (telemetry_id, position),
  constraint answer_telemetry_calls_operation_check
    check (operation in ('embed', 'rewrite', 'rerank', 'answer')),
  constraint answer_telemetry_calls_model_check
    check (model ~ '^[a-z-]{1,32}:[A-Za-z0-9._/-]{1,96}$'),
  constraint answer_telemetry_calls_status_check
    check (status in ('ok', 'timeout', 'failed', 'cancelled', 'unfinished')),
  constraint answer_telemetry_calls_numbers_check
    check (position > 0 and duration_ms >= 0 and input_tokens >= 0 and output_tokens >= 0
       and cost_usd >= 0)
);


-- Row Level Security ----------------------------------------------------------------
-- No policy, so no signed-in token reads or writes these, an Admin's included.
-- Supabase grants every privilege on a new table by name, so they are taken away too.
alter table public.answer_telemetry enable row level security, force row level security;
alter table public.answer_telemetry_calls enable row level security, force row level security;
revoke all on public.answer_telemetry, public.answer_telemetry_calls
  from public, anon, authenticated;


-- save_answer_telemetry -------------------------------------------------------------
-- Saves one question's numbers and its AI calls together. Keys that are not a column
-- are dropped, so a field added by mistake in the app is never stored.
create function public.save_answer_telemetry(p_row jsonb, p_calls jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row  public.answer_telemetry;
begin
  v_row := jsonb_populate_record(null::public.answer_telemetry, p_row);
  v_row.id := gen_random_uuid();
  v_row.created_at := now();
  insert into public.answer_telemetry select v_row.*;

  insert into public.answer_telemetry_calls
    (telemetry_id, position, operation, model, status, duration_ms, input_tokens, output_tokens, cost_usd)
  select v_row.id, e.position, c.operation, c.model, c.status, c.duration_ms, c.input_tokens,
         c.output_tokens, c.cost_usd
    from jsonb_array_elements(p_calls) with ordinality as e(item, position)
   cross join lateral jsonb_populate_record(null::public.answer_telemetry_calls, e.item) c;
end;
$$;

revoke execute on function public.save_answer_telemetry(jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_answer_telemetry(jsonb, jsonb)
  to service_role;


-- delete_expired_answer_telemetry ---------------------------------------------------
-- The privacy notice keeps the numbers about each answer for 6 months (#109).
create function public.delete_expired_answer_telemetry()
returns void
language sql
set search_path = ''
as $$
  delete from public.answer_telemetry where created_at < now() - interval '6 months';
$$;

revoke execute on function public.delete_expired_answer_telemetry()
  from public, anon, authenticated, service_role;

-- 03:20 in Vietnam, after the document requests (03:10).
select cron.schedule(
  'delete-expired-answer-telemetry',
  '20 20 * * *',
  'select public.delete_expired_answer_telemetry()'
);
