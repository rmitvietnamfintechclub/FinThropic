-- 20261208113000_chunk_text_hash.sql
-- PBI-008.5 (#149): a fingerprint of each chunk's text, so the same passage in two
-- different files can be recognised (ADR 0034).
--
-- `text_hash` is the hex SHA-256 of the normalised chunk text: Unicode NFC, every run
-- of whitespace as one space, no space at either end. The worker computes it
-- (ingest/steps/dedupe.py) and writes it with the chunk; chunk_text_hash() below is the
-- same rule in SQL, used to backfill the chunks stored before this migration. Keep the
-- two in step.
--
-- Each file keeps its own rows: delete, reclassify and Row Level Security are unchanged.
-- Search keeps one copy per hash (the next two migrations).

alter table public.chunks add column text_hash text;

comment on column public.chunks.text_hash is
  'Hex SHA-256 of the normalised chunk text (NFC, whitespace runs as one space, trimmed). '
  'Equal in two rows means the same passage; search keeps one copy per hash (ADR 0034).';

-- The SQL twin of ingest/steps/dedupe.py text_hash(). The database is UTF-8, so the
-- conversion is fixed and the function can be immutable. A pgTAP test checks that both
-- give the same hash for the same text.
create function public.chunk_text_hash(input text)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select pg_catalog.encode(
           pg_catalog.sha256(pg_catalog.convert_to(
             pg_catalog.btrim(pg_catalog.regexp_replace(normalize(input, NFC), '\s+', ' ', 'g')),
             'UTF8')),
           'hex')
$$;

update public.chunks set text_hash = public.chunk_text_hash(text);

create index chunks_text_hash_idx on public.chunks (text_hash);


-- The worker's one write (ADR 0016) now stores the hash too. This is the 0015 body
-- with one more column. Same signature, so the grants stay; they are repeated
-- below to keep this file self-explaining.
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
    document_id, chunk_index, page, section, sheet, row, text, text_hash,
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
    item ->> 'text_hash',
    (item -> 'embedding')::text::vector,
    item ->> 'embedding_model',
    item ->> 'pipeline_version'
  from jsonb_array_elements(p_chunks) as item;

  update public.documents
     set status = p_status,
         error = p_error,
         warnings = p_warnings,
         content_hash = coalesce(p_content_hash, content_hash),
         processing_started_at = null  -- kept from 0015 (stale-lock timeout)
   where id = p_document_id;
end;
$$;

comment on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text) is
  'One transaction: replace a document''s chunks (with their text_hash) and set its status, '
  'error, warnings and content_hash. Called by the ingest worker with rpc().';

revoke execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  to service_role;
