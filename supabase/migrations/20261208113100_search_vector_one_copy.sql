-- 20261208113100_search_vector_one_copy.sql
-- PBI-008.5 (#149): vector search returns one copy of a passage that several files
-- hold, so duplicates no longer fill the top results (ADR 0034).
--
-- Same arguments and columns as 0014, so callers and generated types do not change.
--
-- 1. Take the nearest candidates, as before, but more of them (5 x match_count, at
--    most 250): duplicates use up candidates, and the extra ones refill the list.
-- 2. Keep the nearest row of each text_hash. A row with no hash (stored before the
--    hash existed and not backfilled) counts as unique.
-- 3. Return the nearest match_count of what is left.
--
-- Access: security invoker, as before. The read rules (0005) apply in step 1, so the
-- copy kept is always one this person may read: a Member gets the Member copy of a
-- passage even when the EBMB copy is nearer.

create or replace function public.search_chunks_vector(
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
    with candidates as (
      select c.id                                  as cand_id,
             c.document_id                         as cand_document_id,
             d.name                                as cand_document_name,
             c.text                                as cand_text,
             c.page                                as cand_page,
             c.section                             as cand_section,
             c.sheet                               as cand_sheet,
             c.row                                 as cand_row,
             c.embedding <=> query_embedding       as distance,
             coalesce(c.text_hash, c.id::text)     as copy_key
      from public.chunks c
      join public.documents d on d.id = c.document_id
      -- Also here, not only in the read rule: an admin job or the evaluation
      -- runner may call this with the secret key, which bypasses that rule.
      where d.status = 'ready'
      order by c.embedding <=> query_embedding, c.id
      limit least(match_count * 5, 250)
    ),
    one_copy as (
      select distinct on (copy_key) *
      from candidates
      order by copy_key, distance, cand_id
    )
    select cand_id, cand_document_id, cand_document_name, cand_text, cand_page,
           cand_section, cand_sheet, cand_row, 1 - distance
    from one_copy
    order by distance, cand_id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_vector(vector, integer) from public, anon;
grant execute on function public.search_chunks_vector(vector, integer) to authenticated, service_role;
