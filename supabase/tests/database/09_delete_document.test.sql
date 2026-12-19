-- 09_delete_document.test.sql
-- PBI-022.1 (#132), AC1: once a document's row is deleted, none of its chunks can be found by
-- either search, so no answer or citation can use it; the other documents are untouched.
-- DELETE /api/documents/:id deletes the row with the admin client; the chunks go in the same
-- statement (chunks.document_id is on delete cascade).
-- Vectors are 768 numbers: a value in the first two places, zeros after.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a9', 'admin@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a9', 'Admin',  'admin@example.test',  'admin',  'active');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d1', 'Old budget rules', 'pdf', 'd1/old.pdf', 'member',
   '00000000-0000-0000-0000-0000000000a9', 'ready'),
  ('00000000-0000-0000-0000-0000000000d2', 'Club handbook',    'pdf', 'd2/handbook.pdf', 'member',
   '00000000-0000-0000-0000-0000000000a9', 'ready');

insert into public.chunks (id, document_id, chunk_index, page, text, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d1', 0, 1,
   'Budget requests go to the Treasurer one week before the event.',
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000d1', 1, 2,
   'Late budget requests are refused.',
   (array[0.9, 0.44]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-0000000000d2', 0, 1,
   'The club logo is blue and white.',
   (array[0, 1]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test');


-- Before: a member finds the old rules by meaning and by keyword.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select is(
  (select chunk_id from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5) limit 1),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'before the delete, vector search finds the old rules first');
select is(
  (select count(*)::int from public.search_chunks_keyword('budget Treasurer', 5)),
  2, 'before the delete, keyword search finds both chunks of the old rules');
reset role;


-- The Admin deletes the document (the route does this with the admin client).
delete from public.documents where id = '00000000-0000-0000-0000-0000000000d1';

select is(
  (select count(*)::int from public.chunks where document_id = '00000000-0000-0000-0000-0000000000d1'),
  0, 'its chunks are deleted with the row');


-- After: nothing of it can be found, so the question gets other passages or the fallback.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);
select ok(
  not exists (select 1 from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)
     where document_id = '00000000-0000-0000-0000-0000000000d1'),
  'after the delete, vector search returns nothing of it');
select is_empty(
  $$select * from public.search_chunks_keyword('budget Treasurer', 5)$$,
  'after the delete, keyword search finds nothing: the question gets the fallback');
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)),
  1, 'the other document is untouched');
reset role;

select * from finish();

rollback;
