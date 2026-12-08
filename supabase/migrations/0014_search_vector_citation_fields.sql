-- 0014_search_vector_citation_fields.sql
-- PBI-010.1 (#87): return `section`, `sheet` and `row` alongside `page` from
-- `search_chunks_vector` so DOCX, XLSX and CSV citations carry their structured
-- source locations. Forward-only: 0007 stays as merged.

drop function public.search_chunks_vector(vector, integer);

create function public.search_chunks_vector(
  query_embedding vector(768),
  match_count     integer default 10
)
returns table (
  chunk_id       uuid,
  document_id    uuid,
  document_name  text,
  chunk_text     text,
  page           integer,
  section        text,
  sheet          text,
  "row"          integer,
  similarity     double precision
)
language plpgsql
stable
security invoker
-- pgvector's type and its <=> operator live in public, where 0001 created them.
set search_path = public, extensions
as $$
#variable_conflict use_column
begin
  if match_count is null or match_count < 1 or match_count > 50 then
    raise exception 'match_count must be between 1 and 50, got %', match_count
      using errcode = '22023';  -- invalid_parameter_value
  end if;

  if query_embedding is null then
    return;  -- nothing to compare with: an empty list, not every chunk
  end if;

  return query
    select c.id,
           c.document_id,
           d.name,
           c.text,
           c.page,
           c.section,
           c.sheet,
           c.row,
           1 - (c.embedding <=> query_embedding)
    from public.chunks c
    join public.documents d on d.id = c.document_id
    -- Also here, not only in the read rule: an admin job or the evaluation
    -- runner may call this with the secret key, which bypasses that rule.
    where d.status = 'ready'
    order by c.embedding <=> query_embedding, c.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_vector(vector, integer) from public, anon;
grant execute on function public.search_chunks_vector(vector, integer) to authenticated, service_role;
