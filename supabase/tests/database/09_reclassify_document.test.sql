-- 09_reclassify_document.test.sql
-- PBI-022.2 (#133), AC2: a Member finds a document, an Admin changes it to EBMB, and the Member no
-- longer finds it by either search or by its chunk id; changed back, the Member finds it again.
-- PATCH /api/documents/:id updates only documents.access_level, with the admin client.
-- Vectors are 768 numbers: a value in the first two places, zeros after.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a9', 'admin@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB',   'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a9', 'Admin',  'admin@example.test',  'admin',  'active');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d1', 'Budget rules', 'pdf', 'd1/budget.pdf', 'member',
   '00000000-0000-0000-0000-0000000000a9', 'ready');

insert into public.chunks (id, document_id, chunk_index, page, text, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d1', 0, 1,
   'Budget requests go to the Treasurer one week before the event.',
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test');


-- Before: the member finds it by meaning and by keyword.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)),
  1, 'at member level, vector search finds it for a member');
select is(
  (select count(*)::int from public.search_chunks_keyword('budget Treasurer', 5)),
  1, 'at member level, keyword search finds it for a member');
reset role;


-- The Admin changes the level (the route does this with the admin client).
update public.documents set access_level = 'ebmb'
 where id = '00000000-0000-0000-0000-0000000000d1' and access_level <> 'ebmb';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is_empty(
  $$select * from public.search_chunks_vector(
      (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)$$,
  'after the change to EBMB, vector search finds nothing for a member');
select is_empty(
  $$select * from public.search_chunks_keyword('budget Treasurer', 5)$$,
  'after the change to EBMB, keyword search finds nothing for a member');
select is_empty(
  $$select * from public.chunks where id = '00000000-0000-0000-0000-00000000c001'$$,
  'after the change to EBMB, an old citation no longer opens for a member');

select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a2"}', true);
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)),
  1, 'an EBMB still finds it');
reset role;


-- Changed back, the member finds it again.
update public.documents set access_level = 'member'
 where id = '00000000-0000-0000-0000-0000000000d1' and access_level <> 'member';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)),
  1, 'changed back to member level, vector search finds it for a member again');
reset role;

select * from finish();

rollback;
