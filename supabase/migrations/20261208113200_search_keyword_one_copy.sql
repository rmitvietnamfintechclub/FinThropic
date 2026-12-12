-- 20261208113200_search_keyword_one_copy.sql
-- PBI-008.5 (#149): keyword search returns one copy of a passage that several files
-- hold (ADR 0034). Same rule as vector search (20261208113100): more candidates,
-- one row per text_hash (the best rank, the lowest-id readable
-- copy), then the top match_count.
--
-- Same arguments and columns as 0013. Kept apart from the vector migration, as
-- 0006/0007 and 0013/0014 are, so the in-process PGlite evaluation can apply the
-- keyword migrations without pgvector.

create or replace function public.search_chunks_keyword(query text, match_count integer default 10)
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
    with candidates as (
      select c.id                                              as cand_id,
             c.document_id                                     as cand_document_id,
             d.name                                            as cand_document_name,
             c.text                                            as cand_text,
             c.page                                            as cand_page,
             c.section                                         as cand_section,
             c.sheet                                           as cand_sheet,
             c.row                                             as cand_row,
             pg_catalog.ts_rank_cd(c.fts_unaccent, keywords)   as rank,
             c.text_hash                                       as cand_text_hash,
             coalesce(c.text_hash, c.id::text)                 as copy_key
      from public.chunks c
      join public.documents d on d.id = c.document_id
      where c.fts_unaccent @@ keywords
        -- Also here, not only in the read rule: an admin job or the evaluation
        -- runner may call this with the secret key, which bypasses that rule.
        and d.status = 'ready'
      order by 9 desc, c.id
      limit least(match_count * 5, 250)
    ),
    -- One row per passage. The score is the best copy's; the row returned is the copy
    -- with the lowest id among every ready copy this person may read, not only the
    -- candidates. Vector search picks the same row, so RRF adds the two scores for one
    -- chunkId instead of keeping two copies of the passage.
    passages as (
      select copy_key,
             pg_catalog.min(cand_text_hash)  as text_hash,
             pg_catalog.max(rank)            as best_rank,
             (pg_catalog.array_agg(cand_id order by cand_id))[1] as any_id
      from candidates
      group by copy_key
    ),
    chosen as (
      select p.best_rank,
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
           ch.best_rank
    from chosen ch
    join public.chunks r on r.id = ch.chunk_id
    join public.documents d on d.id = r.document_id
    order by ch.best_rank desc, r.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_keyword(text, integer) from public, anon;
grant execute on function public.search_chunks_keyword(text, integer) to authenticated, service_role;
