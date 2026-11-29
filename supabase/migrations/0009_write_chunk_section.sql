-- 0009_write_chunk_section.sql
-- PBI-007.1 (#75): a DOCX chunk keeps its section heading path for the citation.
-- 0008 already creates the write function; this adds the `section` column it must
-- persist. Forward-only: 0008 stays as merged.

create or replace function public.replace_document_chunks(
  p_document_id uuid,
  p_status      text,
  p_error       text,
  p_warnings    jsonb,
  p_chunks      jsonb
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.chunks where document_id = p_document_id;

  insert into public.chunks (
    document_id, chunk_index, page, section, text, embedding, embedding_model, pipeline_version
  )
  select
    p_document_id,
    (item ->> 'chunk_index')::integer,
    (item ->> 'page')::integer,
    item ->> 'section',
    item ->> 'text',
    (item -> 'embedding')::text::vector,
    item ->> 'embedding_model',
    item ->> 'pipeline_version'
  from jsonb_array_elements(p_chunks) as item;

  update public.documents
     set status = p_status,
         error = p_error,
         warnings = p_warnings
   where id = p_document_id;
end;
$$;

revoke execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb)
  to service_role;
