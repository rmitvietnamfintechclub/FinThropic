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
    ), canonical as materialized (
      select distinct on (coalesce(c.text_hash,c.id::text)) c.id,
             octet_length(d.name)+octet_length(coalesce(c.section,''))+octet_length(c.text)+2 as len
      from public.chunks c join public.documents d on d.id=c.document_id
      where d.status='ready'
      order by coalesce(c.text_hash,c.id::text), c.id
    ), stats as materialized (
      select count(*)::float8 as n, avg(len)::float8 as mean_len from canonical
    ), candidates as materialized (
      -- Shortlist passage bodies with the existing full-text column. Include title and section hits too.
      select a.id, a.len, lower(normalize(d.name || ' ' || coalesce(c.section,'') || ' ' || c.text)) as body
      from canonical a join public.chunks c on c.id=a.id join public.documents d on d.id=c.document_id
      where c.fts_unaccent @@ (select public.tsquery_or_agg(plainto_tsquery('simple',ascii_word)) from terms)
        or public.immutable_unaccent(lower(d.name || ' ' || coalesce(c.section,''))) ~
          (select '\m(' || string_agg(ascii_word,'|') || ')\M' from terms)
    ), bodies as materialized (
      select *,public.immutable_unaccent(body) as folded from candidates
    ), freq as materialized (
      select t.arm,t.word,b.id,b.len,
        regexp_count(case when t.fold then b.folded else b.body end, '\m' || t.word || '\M')::float8 as tf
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
