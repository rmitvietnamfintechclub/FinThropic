-- 0011_write_content_hash.sql
-- PBI-008.3 (#81): persist documents.content_hash in the same transaction as
-- the chunks and ready status (ADR 0016), so a second run can skip unchanged files.
-- Forward-only: 0010 stays as merged.

drop function public.replace_document_chunks(uuid, text, text, jsonb, jsonb);

create function public.replace_document_chunks(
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
         content_hash = coalesce(p_content_hash, content_hash)
   where id = p_document_id;
end;
$$;

comment on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text) is
  'One transaction: replace a document''s chunks and set its status, error, warnings and content_hash. '
  'Called by the ingest worker with rpc(); reused by the re-index path (PBI-008.4).';

revoke execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb, text)
  to service_role;
