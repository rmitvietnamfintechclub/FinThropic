-- Opt-in lexical retrieval. Both lists share the caller's canonical corpus and statistics.
-- No new index, chunk copies or service-role reader. See ADR 0040.
create function public.search_chunks_bm25(
  english_query text, original_query text default '', match_count integer default 20
)
returns table (
  arm text, chunk_id uuid, document_id uuid, document_name text, chunk_text text,
  page integer, section text, sheet text, "row" integer, keyword_rank double precision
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
      where d.status='ready' and exists (select 1 from terms)
      order by coalesce(c.text_hash,c.id::text), c.id
    ), stats as materialized (
      select count(*)::float8 as n, avg(len)::float8 as mean_len from canonical
    ), titles as materialized (
      -- Match each title and distinct section once, even when it labels many chunks.
      select d.id from public.documents d
      where d.status='ready' and public.immutable_unaccent(lower(d.name)) ~ (select heading_pattern from filters)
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
    select r.arm,c.id,c.document_id,d.name,c.text,c.page,c.section,c.sheet,c.row,r.score
    from ranked r join public.chunks c on c.id=r.id join public.documents d on d.id=c.document_id
    where r.pos<=match_count order by r.arm,r.pos;
end;
$$;

revoke execute on function public.search_chunks_bm25(text,text,integer) from public,anon;
grant execute on function public.search_chunks_bm25(text,text,integer) to authenticated;
