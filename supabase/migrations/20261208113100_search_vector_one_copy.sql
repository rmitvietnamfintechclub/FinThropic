-- 20261208113100_search_vector_one_copy.sql
-- PBI-008.5 (#149): vector search returns one copy of a passage that several files
-- hold, so duplicates no longer fill the top results (ADR 0034).
--
-- Same arguments and columns as 0014, so callers and generated types do not change.
--
-- 1. Take the nearest candidates, as before, but more of them (5 x match_count, at
--    most 250): duplicates use up candidates, and the extra ones refill the list.
-- 2. Merge the rows of each text_hash: the score is the nearest copy's, the row is the
--    readable ready copy with the lowest id, the same one keyword search returns, so
--    RRF sees one chunkId per passage. A row with no hash (stored before the hash
--    existed and not backfilled) counts as unique.
-- 3. Return the nearest match_count of what is left.
--
-- Access: security invoker, as before. The read rules (0005) apply in step 1, so the
-- copy kept is always one this person may read: a Member gets a Member copy of a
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
             c.text_hash                           as cand_text_hash,
             coalesce(c.text_hash, c.id::text)     as copy_key
      from public.chunks c
      join public.documents d on d.id = c.document_id
      -- Also here, not only in the read rule: an admin job or the evaluation
      -- runner may call this with the secret key, which bypasses that rule.
      where d.status = 'ready'
      order by c.embedding <=> query_embedding, c.id
      limit least(match_count * 5, 250)
    ),
    -- One row per passage. The score is the best copy's; the row returned is the copy
    -- with the lowest id among every ready copy this person may read, not only the
    -- candidates. Keyword search picks the same row, so RRF adds the two scores for one
    -- chunkId instead of keeping two copies of the passage.
    passages as (
      select copy_key,
             pg_catalog.min(cand_text_hash)  as text_hash,
             pg_catalog.min(distance)        as best_distance,
             (pg_catalog.array_agg(cand_id order by cand_id))[1] as any_id
      from candidates
      group by copy_key
    ),
    chosen as (
      select p.best_distance,
             case when p.text_hash is null then p.any_id
                  else (select c2.id
                          from public.chunks c2
                          join public.documents d2 on d2.id = c2.document_id
                         where c2.text_hash = p.text_hash and d2.status = 'ready'
                         order by c2.id
                         limit 1)
             end as chunk_id
      from passages p
    )
    select r.id, r.document_id, d.name, r.text, r.page, r.section, r.sheet, r.row,
           1 - ch.best_distance
    from chosen ch
    join public.chunks r on r.id = ch.chunk_id
    join public.documents d on d.id = r.document_id
    order by ch.best_distance, r.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_vector(vector, integer) from public, anon;
grant execute on function public.search_chunks_vector(vector, integer) to authenticated, service_role;
