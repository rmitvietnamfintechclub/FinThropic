-- 0010_write_chunk_sheet_and_row.sql
-- PBI-007.2 (#76): an XLSX/CSV chunk keeps its sheet name and the first row of
-- its block. 0009 already persists `section`; this adds `sheet` and `row`.
-- Forward-only: 0009 stays as merged.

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
         warnings = p_warnings
   where id = p_document_id;
end;
$$;

revoke execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, text, text, jsonb, jsonb)
  to service_role;
