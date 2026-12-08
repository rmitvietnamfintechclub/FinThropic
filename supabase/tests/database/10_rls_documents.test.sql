-- 10_rls_documents.test.sql
-- PBI-018.3 (#115): Row Level Security on public.documents, case by case.
-- Rule (0005, documents_select_by_level): only ready documents, and a member
-- only those at member level; EBMB members and admins read every ready
-- document; a deactivated account, a token with no profile and a visitor read
-- nothing. No user token writes: uploads, level changes and deletions run on the
-- server with the secret key (PBI-021, PBI-022).
-- Checks are kept to this file's own documents where a seeded document could
-- also be visible, and run on the whole table where any visible row would break
-- the rule. Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(36);

-- Four people and five documents, inserted as the database owner ---------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'ebmb',   'deactivated');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status, error) values
  ('00000000-0000-0000-0000-0000000000d1', 'Club handbook',    'pdf',  'docs/handbook.pdf',  'member',
   '00000000-0000-0000-0000-0000000000a3', 'ready',      null),
  ('00000000-0000-0000-0000-0000000000d2', 'Board minutes',    'docx', 'docs/minutes.docx',  'ebmb',
   '00000000-0000-0000-0000-0000000000a3', 'ready',      null),
  ('00000000-0000-0000-0000-0000000000d3', 'Draft rules',      'pdf',  'docs/draft.pdf',     'member',
   '00000000-0000-0000-0000-0000000000a3', 'processing', null),
  ('00000000-0000-0000-0000-0000000000d4', 'Scanned form',     'pdf',  'docs/scanned.pdf',   'member',
   '00000000-0000-0000-0000-0000000000a3', 'failed',     'no readable text'),
  ('00000000-0000-0000-0000-0000000000d5', 'Sponsor contract', 'pdf',  'docs/contract.pdf',  'ebmb',
   '00000000-0000-0000-0000-0000000000a3', 'uploading',  null);


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.documents$$, 'a visitor sees no document');
select throws_ok(
  $$insert into public.documents (name, file_type, storage_path, access_level, owner, status)
    values ('x.pdf', 'pdf', 'docs/x.pdf', 'member', '00000000-0000-0000-0000-0000000000a3', 'ready')$$,
  '42501', null, 'a visitor cannot add a document');
select is_empty($$update public.documents set access_level = 'member' returning id$$,
  'a visitor cannot change a document');
select is_empty($$delete from public.documents returning id$$,
  'a visitor cannot delete a document');

reset role;


-- Member -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq(
  $$select name from public.documents where id::text like '00000000-0000-0000-0000-0000000000d_'$$,
  $$values ('Club handbook')$$,
  'a member reads the ready member document and nothing else of this file''s five');
select is_empty($$select * from public.documents where access_level <> 'member'$$,
  'a member sees no EBMB document anywhere in the table');
select is_empty($$select * from public.documents where status <> 'ready'$$,
  'a member sees no document that is uploading, processing or failed');
select throws_ok(
  $$insert into public.documents (name, file_type, storage_path, access_level, owner, status)
    values ('x.pdf', 'pdf', 'docs/x.pdf', 'member', '00000000-0000-0000-0000-0000000000a1', 'ready')$$,
  '42501', null, 'a member cannot add a document');
select is_empty(
  $$update public.documents set access_level = 'member'
    where id = '00000000-0000-0000-0000-0000000000d2' returning id$$,
  'a member cannot lower an EBMB document to member level');
select is_empty(
  $$delete from public.documents where id = '00000000-0000-0000-0000-0000000000d1' returning id$$,
  'a member cannot delete a document they can read');


-- EBMB member ----------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select set_eq(
  $$select name from public.documents where id::text like '00000000-0000-0000-0000-0000000000d_'$$,
  $$values ('Club handbook'), ('Board minutes')$$,
  'an EBMB member reads both ready documents, member and EBMB');
select is_empty($$select * from public.documents where status <> 'ready'$$,
  'an EBMB member sees no document that is uploading, processing or failed');
select is_empty(
  $$update public.documents set access_level = 'member'
    where id = '00000000-0000-0000-0000-0000000000d2' returning id$$,
  'an EBMB member cannot change a document level');
select is_empty(
  $$delete from public.documents where id = '00000000-0000-0000-0000-0000000000d2' returning id$$,
  'an EBMB member cannot delete a document');


-- Admin: reads at EBMB level; the admin screens use the secret key ---------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select set_eq(
  $$select name from public.documents where id::text like '00000000-0000-0000-0000-0000000000d_'$$,
  $$values ('Club handbook'), ('Board minutes')$$,
  'an admin token reads the ready documents, like an EBMB member');
select is_empty($$select * from public.documents where status <> 'ready'$$,
  'an admin token sees no document that is uploading, processing or failed');
select throws_ok(
  $$insert into public.documents (name, file_type, storage_path, access_level, owner, status)
    values ('x.pdf', 'pdf', 'docs/x.pdf', 'ebmb', '00000000-0000-0000-0000-0000000000a3', 'uploading')$$,
  '42501', null, 'an admin token cannot add a document');
select is_empty(
  $$update public.documents set status = 'ready'
    where id = '00000000-0000-0000-0000-0000000000d5' returning id$$,
  'an admin token cannot mark a document ready');
select is_empty(
  $$delete from public.documents where id = '00000000-0000-0000-0000-0000000000d1' returning id$$,
  'an admin token cannot delete a document');


-- Deactivated account, unknown token, token without a person ------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');
select is_empty($$select * from public.documents$$,
  'a deactivated EBMB account sees no document');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000ff", "role": "authenticated"}', true);
select lives_ok($$update public.documents set name = 'rewritten'$$,
  'the this account account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.documents$$,
  'the this account account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');
select is_empty($$select * from public.documents$$, 'a token with no profile sees no document');

select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select is_empty($$select * from public.documents$$, 'a token without a person sees no document');

reset role;


-- Nothing above changed a document ---------------------------------------------
select results_eq(
  $$select id, access_level, status from public.documents
    where id::text like '00000000-0000-0000-0000-0000000000d_' order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000d1'::uuid, 'member'::text, 'ready'::text),
           ('00000000-0000-0000-0000-0000000000d2'::uuid, 'ebmb'::text,   'ready'::text),
           ('00000000-0000-0000-0000-0000000000d3'::uuid, 'member'::text, 'processing'::text),
           ('00000000-0000-0000-0000-0000000000d4'::uuid, 'member'::text, 'failed'::text),
           ('00000000-0000-0000-0000-0000000000d5'::uuid, 'ebmb'::text,   'uploading'::text)$$,
  'no document was added, changed or removed through a user token');
select is((select count(*)::int from public.documents where storage_path = 'docs/x.pdf'), 0,
  'no document was added through a user token');

select * from finish();

rollback;
