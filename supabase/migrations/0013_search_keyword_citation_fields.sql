-- 0013_search_keyword_citation_fields.sql
-- PBI-010.1 (#87): return `section`, `sheet` and `row` alongside `page` from
-- `search_chunks_keyword` so DOCX, XLSX and CSV citations carry their structured
-- source locations. Kept separate from vector search (0014), matching 0006/0007,
-- so in-process PGlite evaluation can apply keyword migrations without pgvector.
-- Forward-only: 0006 stays as merged.

drop function public.search_chunks_keyword(text, integer);

create function public.search_chunks_keyword(query text, match_count integer default 10)
returns table (
  chunk_id       uuid,
  document_id    uuid,
  document_name  text,
  chunk_text     text,
  page           integer,
  section        text,
  sheet          text,
  "row"          integer,
  keyword_rank   real
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  keywords tsquery;
begin
  if match_count is null or match_count < 1 or match_count > 50 then
    raise exception 'match_count must be between 1 and 50, got %', match_count
      using errcode = '22023';  -- invalid_parameter_value
  end if;

  keywords := public.keyword_tsquery(query);
  if keywords is null then
    return;  -- nothing to search for: an empty list, not every chunk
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
           pg_catalog.ts_rank_cd(c.fts_unaccent, keywords)
    from public.chunks c
    join public.documents d on d.id = c.document_id
    where c.fts_unaccent @@ keywords
      -- Also here, not only in the read rule: an admin job or the evaluation
      -- runner may call this with the secret key, which bypasses that rule.
      and d.status = 'ready'
    order by 9 desc, c.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_keyword(text, integer) from public, anon;
grant execute on function public.search_chunks_keyword(text, integer) to authenticated, service_role;
