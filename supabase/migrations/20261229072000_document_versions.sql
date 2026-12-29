-- 20261229072000_document_versions.sql
-- PBI-022.4 (#135): the current version of a document answers by default (ADR 0045).
--
-- 1. When a document that names an older one (supersedes_id) becomes ready, the older
--    one stops being current. Not at upload: until the new file is indexed, and if its
--    indexing fails, the older one still answers. It is never deleted.
-- 2. When a current document is deleted, the version it replaced is current again,
--    unless another ready document replaces that one too.
-- 3. The three search functions leave out versions that are not current unless
--    include_old is true, and return each document's version (its effective date, else
--    its academic year; null when it has neither).
--
-- Who may read what does not change: Row Level Security (0005) still decides, and an old
-- citation still opens. The new argument has a default, so the site keeps working while
-- it still runs the code from before this file.


create function public.retire_superseded_document() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.documents set is_current = false where id = new.supersedes_id and is_current;
  return null;
end;
$$;

create trigger documents_retire_superseded
  after insert or update of status, supersedes_id on public.documents
  for each row
  when (new.status = 'ready' and new.supersedes_id is not null)
  execute function public.retire_superseded_document();

-- The trigger acts from now on, so replacements that were ready before it are applied here once.
update public.documents old_version set is_current = false
 where old_version.is_current
   and exists (
     select 1 from public.documents newer
      where newer.supersedes_id = old_version.id and newer.status = 'ready'
   );

create function public.restore_superseded_document() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.documents old_version set is_current = true
   where old_version.id = old.supersedes_id
     and not exists (
       select 1 from public.documents other
        where other.supersedes_id = old_version.id and other.status = 'ready'
     );
  return null;
end;
$$;

-- Only a current, ready document gives its place back: deleting the middle one of three
-- versions changes nothing.
create trigger documents_restore_superseded
  after delete on public.documents
  for each row
  when (old.is_current and old.status = 'ready' and old.supersedes_id is not null)
  execute function public.restore_superseded_document();

revoke execute on function public.retire_superseded_document(), public.restore_superseded_document()
  from public, anon, authenticated;


-- Search ---------------------------------------------------------------------------------
-- The bodies are those of 20261208113100, 20261208113200 and 20261216081507 with the
-- is_current filter and the version column. Of several copies of one passage, a current
-- one is chosen first, in all three the same way, so they still agree on one chunk id.
-- New columns need a new function, so the old ones are dropped first.

drop function public.search_chunks_vector(vector, integer);
drop function public.search_chunks_keyword(text, integer);
drop function public.search_chunks_bm25(text, text, integer);

create function public.search_chunks_vector(
  query_embedding vector(768),
  match_count     integer default 10,
  include_old     boolean default false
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
  similarity     double precision,
  version        text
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
      where d.status = 'ready' and (d.is_current or include_old)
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
                           and (d2.is_current or include_old)
                         order by d2.is_current desc, c2.id
                         limit 1)
             end as chunk_id
      from passages p
    )
    select r.id, r.document_id, d.name, r.text, r.page, r.section, r.sheet, r.row,
           1 - ch.best_distance,
           coalesce(d.effective_date::text, d.academic_year)
    from chosen ch
    join public.chunks r on r.id = ch.chunk_id
    join public.documents d on d.id = r.document_id
    order by ch.best_distance, r.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_vector(vector, integer, boolean) from public, anon;
grant execute on function public.search_chunks_vector(vector, integer, boolean) to authenticated, service_role;


create function public.search_chunks_keyword(
  query text, match_count integer default 10, include_old boolean default false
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
  keyword_rank   real,
  version        text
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
        and (d.is_current or include_old)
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
                           and (d2.is_current or include_old)
                         order by d2.is_current desc, c2.id
                         limit 1)
             end as chunk_id
      from passages p
    )
    select r.id, r.document_id, d.name, r.text, r.page, r.section, r.sheet, r.row,
           ch.best_rank,
           coalesce(d.effective_date::text, d.academic_year)
    from chosen ch
    join public.chunks r on r.id = ch.chunk_id
    join public.documents d on d.id = r.document_id
    order by ch.best_rank desc, r.id
    limit match_count;
end;
$$;

revoke execute on function public.search_chunks_keyword(text, integer, boolean) from public, anon;
grant execute on function public.search_chunks_keyword(text, integer, boolean) to authenticated, service_role;


create function public.search_chunks_bm25(
  english_query text, original_query text default '', match_count integer default 20,
  include_old boolean default false
)
returns table (
  arm text, chunk_id uuid, document_id uuid, document_name text, chunk_text text,
  page integer, section text, sheet text, "row" integer, keyword_rank double precision,
  version text
)
language plpgsql stable security invoker set search_path = ''
as $$
#variable_conflict use_column
begin
  if match_count is null or match_count not between 1 and 50
     or length(english_query) > 1000 or length(original_query) > 1000 then
    raise exception 'invalid BM25 search bounds' using errcode = '22023';
  end if;

  return query
    with queries(arm, string, fold) as (
      values ('en', english_query, true),
             ('original', original_query, public.immutable_unaccent(original_query) = original_query)
    ), words as (
      select q.arm, q.fold, i,
             case when q.fold then public.immutable_unaccent(t) else t end as word
      from queries q cross join lateral regexp_split_to_table(lower(normalize(q.string)), '[^[:alnum:]_]+') with ordinality as input(t,i)
      where length(t) between 1 and 128 and t <> all(public.search_stop_words())
    ), terms as materialized (
      -- Bound work for long questions. Only literal word characters enter the patterns.
      select arm, fold, word, public.immutable_unaccent(word) as ascii_word
      from (
        select arm,fold,word,row_number() over (partition by arm order by min(i)) as pos
        from words where public.immutable_unaccent(word) ~ '^[[:alnum:]_]+$'
        group by arm,fold,word
      ) unique_terms where pos<=24
    ), filters as materialized (
      select public.tsquery_or_agg(plainto_tsquery('simple',ascii_word)) as body_query,
             '\m(' || string_agg(ascii_word,'|') || ')\M' as heading_pattern,
             bool_or(not fold) as need_accents
      from terms
    ), canonical as materialized (
      -- Carry only the match flag into the sort, never the passage text or tsvector.
      select distinct on (coalesce(c.text_hash,c.id::text)) c.id, c.document_id, c.section,
             octet_length(d.name)+octet_length(coalesce(c.section,''))+octet_length(c.text)+2 as len,
             c.fts_unaccent @@ (select body_query from filters) as matched
      from public.chunks c join public.documents d on d.id=c.document_id
      where d.status='ready' and (d.is_current or include_old) and exists (select 1 from terms)
      order by coalesce(c.text_hash,c.id::text), d.is_current desc, c.id
    ), stats as materialized (
      select count(*)::float8 as n, avg(len)::float8 as mean_len from canonical
    ), titles as materialized (
      -- Match each title and distinct section once, even when it labels many chunks.
      select d.id from public.documents d
      where d.status='ready' and (d.is_current or include_old)
        and public.immutable_unaccent(lower(d.name)) ~ (select heading_pattern from filters)
    ), sections as materialized (
      select section from (select distinct section from canonical where section is not null) s
      where public.immutable_unaccent(lower(section)) ~ (select heading_pattern from filters)
    ), matches as materialized (
      select id,len from canonical where matched or document_id in (select id from titles)
        or section in (select section from sections)
    ), candidates as materialized (
      select m.id, m.len, lower(d.name || ' ' || coalesce(c.section,'') || ' ' || c.text) as body
      from matches m join public.chunks c on c.id=m.id join public.documents d on d.id=c.document_id
    ), bodies as materialized (
      -- unaccent handles combining marks. Keep the accent-sensitive copy only for
      -- accented queries and compose decomposed Vietnamese before counting words.
      select id, len,
             case when not (select need_accents from filters) then null
                  when body ~ U&'[\0300-\036F]' then normalize(body)
                  else body end as accented,
             case when octet_length(body)=length(body) then body
                  else public.immutable_unaccent(body) end as folded
      from candidates
    ), freq as materialized (
      select t.arm,t.word,b.id,b.len,
        regexp_count(case when t.fold then b.folded else b.accented end, '\m' || t.word || '\M')::float8 as tf
      from bodies b cross join terms t
      where strpos(b.folded,t.ascii_word)>0
    ), weighted as (
      select *, count(*) over (partition by arm,word) as df from freq where tf>0
    ), scores as (
      -- BM25 k1=1.2, b=.75. Byte length is a cheap proxy for passage length.
      select arm,id,sum(ln(1+(n-df+0.5)/(df+0.5)) * (2.2*tf)/(tf+1.2*(0.25+0.75*len/mean_len))) as score
      from weighted cross join stats group by arm,id
    ), ranked as (
      select *,row_number() over (partition by arm order by score desc,id) as pos from scores
    )
    select r.arm,c.id,c.document_id,d.name,c.text,c.page,c.section,c.sheet,c.row,r.score,
           coalesce(d.effective_date::text, d.academic_year)
    from ranked r join public.chunks c on c.id=r.id join public.documents d on d.id=c.document_id
    where r.pos<=match_count order by r.arm,r.pos;
end;
$$;

revoke execute on function public.search_chunks_bm25(text,text,integer,boolean) from public,anon;
grant execute on function public.search_chunks_bm25(text,text,integer,boolean) to authenticated;
