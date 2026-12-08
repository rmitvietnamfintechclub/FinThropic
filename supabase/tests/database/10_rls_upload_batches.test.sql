-- 10_rls_upload_batches.test.sql
-- PBI-018.3 (#115): Row Level Security on public.upload_batches, case by case.
-- Rule: no policy, so no user token reads or writes a batch, whatever the role.
-- The upload screens (PBI-021) read and write batches on the server with the
-- secret key. A policy added later must change this file in the same PR.
-- The table holds a row first, so an empty result proves the rule. Runs in a
-- transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- Four people and one batch, inserted as the database owner -------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'admin',  'deactivated');

insert into public.upload_batches (id, uploaded_by, done_count, failed_count)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 2, 1);


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.upload_batches set done_count = done_count + 100$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.upload_batches$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.upload_batches$$, 'a visitor sees no batch');
select throws_ok(
  $$insert into public.upload_batches (uploaded_by) values ('00000000-0000-0000-0000-0000000000a3')$$,
  '42501', null, 'a visitor cannot create a batch');
select is_empty($$update public.upload_batches set done_count = 99 returning id$$,
  'a visitor cannot change a batch');
select is_empty($$delete from public.upload_batches returning id$$,
  'a visitor cannot delete a batch');

reset role;


-- Member and EBMB member ---------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.upload_batches set done_count = done_count + 100$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.upload_batches$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.upload_batches$$, 'a member sees no batch');
select throws_ok(
  $$insert into public.upload_batches (uploaded_by) values ('00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a member cannot create a batch');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.upload_batches set done_count = done_count + 100$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.upload_batches$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.upload_batches$$, 'an EBMB member sees no batch');
select throws_ok(
  $$insert into public.upload_batches (uploaded_by) values ('00000000-0000-0000-0000-0000000000a2')$$,
  '42501', null, 'an EBMB member cannot create a batch');


-- Admin: even the batch they uploaded stays on the server side -------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.upload_batches set done_count = done_count + 100$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.upload_batches$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.upload_batches$$,
  'an admin token sees no batch, not even their own');
select throws_ok(
  $$insert into public.upload_batches (uploaded_by) values ('00000000-0000-0000-0000-0000000000a3')$$,
  '42501', null, 'an admin token cannot create a batch');
select is_empty(
  $$update public.upload_batches set failed_count = 0
    where id = '00000000-0000-0000-0000-0000000000b1' returning id$$,
  'an admin token cannot change the batch counts');
select is_empty(
  $$delete from public.upload_batches where id = '00000000-0000-0000-0000-0000000000b1' returning id$$,
  'an admin token cannot delete a batch');


-- Deactivated admin ----------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.upload_batches set done_count = done_count + 100$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.upload_batches$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.upload_batches$$, 'a deactivated admin sees no batch');

reset role;


-- Nothing above changed the batch ---------------------------------------------
select results_eq(
  $$select uploaded_by, done_count, failed_count from public.upload_batches
    where id = '00000000-0000-0000-0000-0000000000b1'$$,
  $$values ('00000000-0000-0000-0000-0000000000a3'::uuid, 2, 1)$$,
  'the batch was not changed or removed through a user token');

select * from finish();

rollback;
