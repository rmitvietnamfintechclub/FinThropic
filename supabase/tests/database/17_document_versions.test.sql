-- 17_document_versions.test.sql
-- PBI-022.4 (#135): with a 2024 and a 2025 guideline, a member finds the 2025 one; the 2024 one only
-- when older versions are asked for. The 2024 one leaves only once the 2025 one is ready, is never
-- deleted, and comes back when the 2025 one is deleted.
-- Vectors are 768 numbers: a value in the first two places, zeros after.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a9', 'admin@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB',   'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a9', 'Admin',  'admin@example.test',  'admin',  'active');

insert into public.documents
  (id, name, file_type, storage_path, access_level, owner, status, academic_year, effective_date, supersedes_id) values
  ('00000000-0000-0000-0000-0000000000d1', 'Guideline 2024', 'pdf', 'd1/g.pdf', 'member', '00000000-0000-0000-0000-0000000000a9', 'ready', '2024', null, null),
  ('00000000-0000-0000-0000-0000000000d2', 'Guideline 2025', 'pdf', 'd2/g.pdf', 'member', '00000000-0000-0000-0000-0000000000a9', 'processing', null, '2025-10-01', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000d3', 'Logo rules',     'pdf', 'd3/l.pdf', 'member', '00000000-0000-0000-0000-0000000000a9', 'ready', null, null, null);

-- Both guidelines hold the contact passage word for word: the same text_hash.
insert into public.chunks (id, document_id, chunk_index, page, text, text_hash, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d1', 0, 1, 'Budget requests go in one week before the event.', 'h1',
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000d1', 1, 2, 'Contact the Treasurer about a budget.', 'same',
   (array[0.9, 0.44]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-0000000000d2', 0, 1, 'Budget requests go in two weeks before the event.', 'h2',
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-0000000000d2', 1, 2, 'Contact the Treasurer about a budget.', 'same',
   (array[0.9, 0.44]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-0000000000d3', 0, 1, 'The club logo is blue.', 'h3',
   (array[0, 1]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test');

create function pg_temp.vector_docs(old boolean) returns text language sql as $$
  select string_agg(distinct document_name || ' ' || coalesce(version, 'no version'), ', ')
    from public.search_chunks_vector((array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10, old)
$$;
create function pg_temp.keyword_docs(old boolean) returns text language sql as $$
  select string_agg(distinct document_name || ' ' || coalesce(version, 'no version'), ', ')
    from public.search_chunks_keyword('budget', 10, old)
$$;
create function pg_temp.bm25_docs(old boolean) returns text language sql as $$
  select string_agg(distinct document_name || ' ' || coalesce(version, 'no version'), ', ')
    from public.search_chunks_bm25('budget', '', 10, old)
$$;


-- While the 2025 file is still being indexed, the 2024 one answers.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(pg_temp.keyword_docs(false), 'Guideline 2024 2024',
  'until the new version is ready, the old one answers');
reset role;

-- A failed file replaces nothing.
update public.documents set status = 'failed', error = 'no text' where id = '00000000-0000-0000-0000-0000000000d2';
select ok((select is_current from public.documents where id = '00000000-0000-0000-0000-0000000000d1'),
  'a new version that failed leaves the old one current');

-- The worker marks it ready.
update public.documents set status = 'ready', error = null where id = '00000000-0000-0000-0000-0000000000d2';
select ok(not (select is_current from public.documents where id = '00000000-0000-0000-0000-0000000000d1'),
  'once the new version is ready, the old one is not current');
select ok((select is_current from public.documents where id = '00000000-0000-0000-0000-0000000000d3'), 'other documents stay current');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(pg_temp.vector_docs(false), 'Guideline 2025 2025-10-01, Logo rules no version',
  'vector search finds the 2025 guideline only, with its date');
select is(pg_temp.keyword_docs(false), 'Guideline 2025 2025-10-01', 'keyword search finds the 2025 guideline only');
select is(pg_temp.bm25_docs(false), 'Guideline 2025 2025-10-01', 'BM25 finds the 2025 guideline only');
select is(pg_temp.vector_docs(true), 'Guideline 2024 2024, Guideline 2025 2025-10-01, Logo rules no version',
  'asked for older versions, vector search finds both, each with its year or date');
select is(pg_temp.keyword_docs(true), 'Guideline 2024 2024, Guideline 2025 2025-10-01',
  'asked for older versions, keyword search finds both');
select is(pg_temp.bm25_docs(true), 'Guideline 2024 2024, Guideline 2025 2025-10-01',
  'asked for older versions, BM25 finds both');

-- A passage both versions hold comes from the current one, in all three.
select ok(
  exists (select 1 from public.search_chunks_vector((array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10, true) where chunk_id = '00000000-0000-0000-0000-00000000c004')
  and exists (select 1 from public.search_chunks_keyword('Treasurer', 10, true) where chunk_id = '00000000-0000-0000-0000-00000000c004')
  and exists (select 1 from public.search_chunks_bm25('Treasurer', '', 10, true) where chunk_id = '00000000-0000-0000-0000-00000000c004'),
  'a passage in both versions is taken from the current one');
select is(
  (select count(*)::int from public.search_chunks_vector((array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10)), 3,
  'called without the new argument, search leaves the old version out');
select isnt_empty($$select 1 from public.chunks where id = '00000000-0000-0000-0000-00000000c001'$$,
  'an old citation of the 2024 guideline still opens');
reset role;

-- Asking for older versions never widens who may read.
update public.documents set access_level = 'ebmb' where id = '00000000-0000-0000-0000-0000000000d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(pg_temp.keyword_docs(true), 'Guideline 2025 2025-10-01',
  'a member never finds an old version above their level');
reset role;

-- Three versions: deleting the middle one changes nothing, deleting the newest gives its place back.
insert into public.documents (id, name, file_type, storage_path, access_level, owner, status, academic_year, supersedes_id) values
  ('00000000-0000-0000-0000-0000000000d4', 'Guideline 2026', 'pdf', 'd4/g.pdf', 'member', '00000000-0000-0000-0000-0000000000a9', 'ready', '2026', '00000000-0000-0000-0000-0000000000d2');
select is((select string_agg(name, ', ' order by name) from public.documents where is_current),
  'Guideline 2026, Logo rules', 'only the newest of three versions is current');
delete from public.documents where id = '00000000-0000-0000-0000-0000000000d4';
select is((select string_agg(name, ', ' order by name) from public.documents where is_current),
  'Guideline 2025, Logo rules', 'deleting the newest makes the one before it current again');
insert into public.documents (id, name, file_type, storage_path, access_level, owner, status, academic_year, supersedes_id) values
  ('00000000-0000-0000-0000-0000000000d4', 'Guideline 2026', 'pdf', 'd4/g.pdf', 'member', '00000000-0000-0000-0000-0000000000a9', 'ready', '2026', '00000000-0000-0000-0000-0000000000d2');
delete from public.documents where id = '00000000-0000-0000-0000-0000000000d2';
select is((select string_agg(name, ', ' order by name) from public.documents where is_current),
  'Guideline 2026, Logo rules', 'deleting a version that is not current changes nothing');

select * from finish();

rollback;
