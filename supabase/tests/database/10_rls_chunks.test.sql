-- 10_rls_chunks.test.sql
-- PBI-018.3 (#115): Row Level Security on public.chunks, case by case.
-- Rule (0005, chunks_select_by_level): a chunk is readable exactly when its
-- document is (ready, and at member level for a member). No user token writes:
-- only the worker writes chunks, with the secret key, through
-- replace_document_chunks (0008), which a user token cannot even call.
-- This is the leak PBI-018 AC2 is about: if a change lets a member read an EBMB
-- chunk, this file fails and the required `database` check blocks the merge.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(32);

-- Four people, three documents and their chunks, inserted as the database owner --
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'member', 'deactivated');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d1', 'Club handbook', 'pdf', 'docs/handbook.pdf', 'member',
   '00000000-0000-0000-0000-0000000000a3', 'ready'),
  ('00000000-0000-0000-0000-0000000000d2', 'Board minutes', 'pdf', 'docs/minutes.pdf',  'ebmb',
   '00000000-0000-0000-0000-0000000000a3', 'ready'),
  ('00000000-0000-0000-0000-0000000000d3', 'Draft rules',   'pdf', 'docs/draft.pdf',    'member',
   '00000000-0000-0000-0000-0000000000a3', 'processing');

insert into public.chunks (id, document_id, chunk_index, page, text, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 0, 1,
   'Members meet every Friday.', array_fill(0, array[768])::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 1, 2,
   'The fee is paid each semester.', array_fill(0, array[768])::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d2', 0, 1,
   'The board approved the budget.', array_fill(0, array[768])::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000d3', 0, 1,
   'Draft text, not published.', array_fill(0, array[768])::vector, 'test-model', 'test');


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.chunks$$, 'a visitor sees no chunk');
select throws_ok(
  $$insert into public.chunks (document_id, chunk_index, text, embedding, embedding_model, pipeline_version)
    values ('00000000-0000-0000-0000-0000000000d1', 9, 'Injected.', array_fill(0, array[768])::vector, 'x', 'x')$$,
  '42501', null, 'a visitor cannot add a chunk');
select throws_ok(
  $$select public.replace_document_chunks('00000000-0000-0000-0000-0000000000d1', 'failed', 'x', '[]', '[]')$$,
  '42501', null, 'a visitor cannot call the worker''s write function');

reset role;


-- Member -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select set_eq(
  $$select id from public.chunks where id::text like '00000000-0000-0000-0000-0000000000c_'$$,
  $$values ('00000000-0000-0000-0000-0000000000c1'::uuid), ('00000000-0000-0000-0000-0000000000c2'::uuid)$$,
  'a member reads the chunks of the ready member document only');
select is_empty(
  $$select * from public.chunks where document_id = '00000000-0000-0000-0000-0000000000d2'$$,
  'a member cannot read an EBMB chunk even by asking for its document id');
select is_empty(
  $$select * from public.chunks where id = '00000000-0000-0000-0000-0000000000c4'$$,
  'a member cannot read a chunk of a document that is still processing');
select throws_ok(
  $$insert into public.chunks (document_id, chunk_index, text, embedding, embedding_model, pipeline_version)
    values ('00000000-0000-0000-0000-0000000000d1', 9, 'Injected.', array_fill(0, array[768])::vector, 'x', 'x')$$,
  '42501', null, 'a member cannot add a chunk to a document they can read');
select is_empty(
  $$update public.chunks set text = 'Changed.'
    where id = '00000000-0000-0000-0000-0000000000c1' returning id$$,
  'a member cannot change the text of a chunk they can read');
select is_empty(
  $$delete from public.chunks where document_id = '00000000-0000-0000-0000-0000000000d1' returning id$$,
  'a member cannot delete chunks');


-- EBMB member ----------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select set_eq(
  $$select id from public.chunks where id::text like '00000000-0000-0000-0000-0000000000c_'$$,
  $$values ('00000000-0000-0000-0000-0000000000c1'::uuid), ('00000000-0000-0000-0000-0000000000c2'::uuid),
           ('00000000-0000-0000-0000-0000000000c3'::uuid)$$,
  'an EBMB member reads the chunks of both ready documents');
select is_empty(
  $$select * from public.chunks where id = '00000000-0000-0000-0000-0000000000c4'$$,
  'an EBMB member cannot read a chunk of a document that is still processing');
select throws_ok(
  $$select public.replace_document_chunks('00000000-0000-0000-0000-0000000000d2', 'failed', 'x', '[]', '[]')$$,
  '42501', null, 'an EBMB member cannot call the worker''s write function');


-- Admin ----------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select set_eq(
  $$select id from public.chunks where id::text like '00000000-0000-0000-0000-0000000000c_'$$,
  $$values ('00000000-0000-0000-0000-0000000000c1'::uuid), ('00000000-0000-0000-0000-0000000000c2'::uuid),
           ('00000000-0000-0000-0000-0000000000c3'::uuid)$$,
  'an admin token reads the chunks of the ready documents, like an EBMB member');
select is_empty(
  $$delete from public.chunks where document_id = '00000000-0000-0000-0000-0000000000d2' returning id$$,
  'an admin token cannot delete chunks: deletion runs on the server (PBI-022.1)');
select is_empty(
  $$update public.chunks set embedding = array_fill(1, array[768])::vector
    where id = '00000000-0000-0000-0000-0000000000c3' returning id$$,
  'an admin token cannot change an embedding');
select throws_ok(
  $$select public.replace_document_chunks('00000000-0000-0000-0000-0000000000d2', 'failed', 'x', '[]', '[]')$$,
  '42501', null, 'an admin token cannot call the worker''s write function');


-- Deactivated account and unknown token --------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');
select is_empty($$select * from public.chunks$$, 'a deactivated account sees no chunk');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000ff", "role": "authenticated"}', true);
select lives_ok($$update public.chunks set text = 'rewritten'$$,
  'the this account account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.chunks$$,
  'the this account account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');
select is_empty($$select * from public.chunks$$, 'a token with no profile sees no chunk');

reset role;


-- Nothing above changed a chunk ------------------------------------------------
select results_eq(
  $$select id, text from public.chunks where document_id in (
      '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2',
      '00000000-0000-0000-0000-0000000000d3') order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000c1'::uuid, 'Members meet every Friday.'::text),
           ('00000000-0000-0000-0000-0000000000c2'::uuid, 'The fee is paid each semester.'::text),
           ('00000000-0000-0000-0000-0000000000c3'::uuid, 'The board approved the budget.'::text),
           ('00000000-0000-0000-0000-0000000000c4'::uuid, 'Draft text, not published.'::text)$$,
  'no chunk was added, changed or removed through a user token');
select results_eq(
  $$select status from public.documents where id in (
      '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2') order by id$$,
  $$values ('ready'::text), ('ready'::text)$$,
  'the refused calls to the worker''s write function failed no document');

select * from finish();

rollback;
