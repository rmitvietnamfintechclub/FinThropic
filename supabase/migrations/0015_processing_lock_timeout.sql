-- 0015_processing_lock_timeout.sql
-- PBI-008.7 (#300): record when a document's processing lock was taken and let
-- the next ingest run atomically reclaim locks older than the configured limit
-- after a worker crash.
-- Forward-only: 0011 (and in-flight 0012..0014) stay untouched.

alter table public.documents
  add column processing_started_at timestamptz;

comment on column public.documents.processing_started_at is
  'UTC timestamp when the active processing lock was acquired; null when the document is not processing (#300).';

create or replace function public.replace_document_chunks(
  p_document_id  uuid,
  p_status       text,
  p_error        text,
  p_warnings     jsonb,
  p_chunks       jsonb,
  p_content_hash text default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.chunks where document_id = p_document_id;

  insert into public.chunks (
    document_id, chunk_index, page, section, sheet, row, text,
    embedding, embedding_model, pipeline_version
  )
  select
    p_document_id,
    (item ->> 'chunk_index')::integer,
    (item ->> 'page')::integer,
    item ->> 'section',
    item ->> 'sheet',
    (item ->> 'row')::integer,
    item ->> 'text',
    (item -> 'embedding')::text::vector,
    item ->> 'embedding_model',
    item ->> 'pipeline_version'
  from jsonb_array_elements(p_chunks) as item;

  update public.documents
     set status = p_status,
         error = p_error,
         warnings = p_warnings,
         content_hash = coalesce(p_content_hash, content_hash),
         processing_started_at = null
   where id = p_document_id;
end;
$$;

revoke execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  to service_role;

create function public.acquire_processing_lock(
  p_document_id         uuid,
  p_stale_after_seconds integer default 1800
) returns table (
  acquired                  boolean,
  reclaimed                 boolean,
  previous_lock_age_seconds integer
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now             timestamptz := now();
  v_prev_status     text;
  v_prev_started_at timestamptz;
  v_age_seconds     integer;
begin
  if p_stale_after_seconds is null or p_stale_after_seconds <= 0 then
    raise exception 'p_stale_after_seconds must be positive' using errcode = '22023';
  end if;

  select d.status, d.processing_started_at
    into v_prev_status, v_prev_started_at
    from public.documents d
   where d.id = p_document_id
     for update;

  if not found then
    return query select false, false, null::integer;
    return;
  end if;

  if v_prev_status = 'processing'
     and v_prev_started_at is not null
     and v_prev_started_at > v_now - make_interval(secs => p_stale_after_seconds) then
    return query select false, false, null::integer;
    return;
  end if;

  update public.documents
     set status = 'processing',
         processing_started_at = v_now
   where id = p_document_id;

  if v_prev_status = 'processing' then
    if v_prev_started_at is not null then
      v_age_seconds := greatest(0, floor(extract(epoch from (v_now - v_prev_started_at)))::integer);
    end if;
    return query select true, true, v_age_seconds;
  else
    return query select true, false, null::integer;
  end if;
end;
$$;

comment on function public.acquire_processing_lock(uuid, integer) is
  'Atomically lock a document for indexing (status = ''processing'', processing_started_at = now()). '
  'Reclaims an existing processing lock only when processing_started_at is null or older than p_stale_after_seconds (#300).';

revoke execute on function public.acquire_processing_lock(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.acquire_processing_lock(uuid, integer)
  to service_role;
