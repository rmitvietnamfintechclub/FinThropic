-- Per-role BM25, source identity, citation fields and visibility changes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
select ok(not has_function_privilege('anon','public.search_chunks_bm25(text,text,integer,boolean)','execute'),
          'anonymous callers cannot run the bilingual search');

insert into auth.users(id,email) values
  ('00000000-0000-0000-0000-000000000001','member@example.test'),
  ('00000000-0000-0000-0000-000000000002','board@example.test');
insert into public.profiles(user_id,name,email,role,status) values
  ('00000000-0000-0000-0000-000000000001','Member','member@example.test','member','active'),
  ('00000000-0000-0000-0000-000000000002','Board','board@example.test','ebmb','active');
insert into public.documents(id,name,file_type,storage_path,access_level,owner,status)
select id::uuid,title,'docx',id,lvl,'00000000-0000-0000-0000-000000000002'::uuid,state
from (values
  ('00000000-0000-0000-0000-000000000011','Newsletter','member','ready'),
  ('00000000-0000-0000-0000-000000000012','Board','ebmb','ready'),
  ('00000000-0000-0000-0000-000000000013','Pending','member','processing')
) as docs(id,title,lvl,state);
insert into public.chunks(id,document_id,chunk_index,section,text,text_hash,embedding,embedding_model,pipeline_version)
select cid::uuid,did::uuid,ix,heading,body,public.chunk_text_hash(body),
       array_fill(1::real,array[768])::vector,'test','test'
from (values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000012',0,'Board','Workshop'),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000011',0,'2026-03-01 Summit','Workshop'),
 ('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000011',1,'Finance','ngân sách'),
 ('00000000-0000-0000-0000-000000000024','00000000-0000-0000-0000-000000000012',1,'Finance','confidential'),
 ('00000000-0000-0000-0000-000000000025','00000000-0000-0000-0000-000000000013',0,'Finance','unready'),
 ('00000000-0000-0000-0000-000000000026','00000000-0000-0000-0000-000000000011',2,'Finance',normalize('tuyển dụng',NFD)),
 ('00000000-0000-0000-0000-000000000027','00000000-0000-0000-0000-000000000011',3,null,'mentoring')
) as bodies(cid,did,ix,heading,body);

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001"}',true);
select is_empty($$select * from public.search_chunks_bm25('confidential unready','confidential')$$,
                'neither arm reveals restricted or unfinished passages');
select is((select section from public.search_chunks_bm25('workshop')), '2026-03-01 Summit',
          'only the readable duplicate can be cited');
select is((select chunk_text from public.search_chunks_bm25('summit')), 'Workshop','find by section');
select is((select count(*)::int from public.search_chunks_bm25('newsletter')),4,'find by title even without a section');
select is((select count(*)::int from public.search_chunks_bm25('finance')),2,
          'one heading match finds all its readable passages and no restricted copies');
select is((select count(*)::int from public.search_chunks_bm25('mentoring') where section is null),1,
          'body-only match can have no section');
select is((select count(*)::int from public.search_chunks_bm25('tuyen dung','tuyển dụng')),2,
          'both arms match decomposed Vietnamese in the source');
select is_empty($$select * from public.search_chunks_bm25('','tuyền')$$,
                'decomposed accents do not turn into an unaccented match');
select is_empty($$select * from public.search_chunks_bm25('what the','và của')$$,
                'stop words alone cannot match a title or section');
select is((select count(*)::int from public.search_chunks_bm25('ngan sach','ngân sách')),2,
          'fold English and keep accented Vietnamese');
select is_empty($$select * from public.search_chunks_bm25('','ngắn')$$,'keep Vietnamese accents distinct');
select is((select count(*)::int from public.search_chunks_bm25('newsletter','newsletter',1)),2,
          'limit each arm separately');
select throws_ok($$select * from public.search_chunks_bm25('','','0'::integer)$$,
                 '22023','invalid BM25 search bounds','reject invalid bounds');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002"}',true);
select is((select count(*)::int from public.search_chunks_bm25('workshop')),1,'one canonical copy');
select is((select document_name from public.search_chunks_bm25('confidential')), 'Board','board source available');
reset role;
update public.profiles set status='deactivated' where user_id='00000000-0000-0000-0000-000000000002';
set local role authenticated;
select is_empty($$select * from public.search_chunks_bm25('workshop','confidential')$$,
                'deactivation takes effect on the next query');
select * from finish();
rollback;
