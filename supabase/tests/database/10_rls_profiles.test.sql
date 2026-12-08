-- 10_rls_profiles.test.sql
-- PBI-018.3 (#115): Row Level Security on public.profiles, case by case.
-- Rule (0003, profiles_select_own): a signed-in person reads only their own row,
-- and nobody writes through a user token; accounts are created and changed on
-- the server with the secret key (PBI-015). The auth service reads the caller's
-- own row with their token to check role and status
-- (accounts/repositories/profile.repository.ts), so a deactivated account must
-- still read its own row: that is how the server knows to refuse it.
-- The table holds rows first, so an empty result proves the rule, not an empty
-- table. Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Four people, inserted as the database owner ---------------------------------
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


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.profiles$$, 'a visitor sees no profile');
select throws_ok(
  $$insert into public.profiles (user_id, name, email)
    values ('00000000-0000-0000-0000-0000000000a1', 'Intruder', 'x@example.test')$$,
  '42501', null, 'a visitor cannot insert a profile');
select is_empty($$update public.profiles set name = 'Changed' returning user_id$$,
  'a visitor cannot update a profile');
select is_empty($$delete from public.profiles returning user_id$$,
  'a visitor cannot delete a profile');

reset role;


-- Member -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq($$select user_id from public.profiles$$,
  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid)$$,
  'a member reads exactly their own profile');
select is_empty(
  $$select * from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a3'$$,
  'a member cannot read an admin profile even by asking for its id');
select is_empty(
  $$update public.profiles set role = 'admin'
    where user_id = '00000000-0000-0000-0000-0000000000a1' returning user_id$$,
  'a member cannot make themselves admin');
select is_empty(
  $$update public.profiles set status = 'active'
    where user_id = '00000000-0000-0000-0000-0000000000a4' returning user_id$$,
  'a member cannot reactivate someone else');
select throws_ok(
  $$insert into public.profiles (user_id, name, email)
    values ('00000000-0000-0000-0000-0000000000ff', 'New', 'new@example.test')$$,
  '42501', null, 'a member cannot create a profile');
select is_empty(
  $$delete from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1' returning user_id$$,
  'a member cannot delete their own profile');


-- EBMB member ----------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq($$select user_id from public.profiles$$,
  $$values ('00000000-0000-0000-0000-0000000000a2'::uuid)$$,
  'an EBMB member reads exactly their own profile');
select is_empty(
  $$update public.profiles set role = 'admin'
    where user_id = '00000000-0000-0000-0000-0000000000a2' returning user_id$$,
  'an EBMB member cannot make themselves admin');


-- Admin: the accounts screens read and change other rows on the server ----------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq($$select user_id from public.profiles$$,
  $$values ('00000000-0000-0000-0000-0000000000a3'::uuid)$$,
  'an admin token reads only the admin''s own profile');
select is_empty(
  $$update public.profiles set role = 'ebmb'
    where user_id = '00000000-0000-0000-0000-0000000000a1' returning user_id$$,
  'an admin token cannot change someone else''s role');
select is_empty(
  $$delete from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1' returning user_id$$,
  'an admin token cannot delete someone else''s profile');
select throws_ok(
  $$insert into public.profiles (user_id, name, email)
    values ('00000000-0000-0000-0000-0000000000ff', 'New', 'new@example.test')$$,
  '42501', null, 'an admin token cannot create a profile');


-- Deactivated account, unknown token, token without a person ------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq($$select user_id, status from public.profiles$$,
  $$values ('00000000-0000-0000-0000-0000000000a4'::uuid, 'deactivated'::text)$$,
  'a deactivated account reads only its own row, so the server can see the status and refuse it');
select is_empty(
  $$update public.profiles set status = 'active'
    where user_id = '00000000-0000-0000-0000-0000000000a4' returning user_id$$,
  'a deactivated account cannot reactivate itself');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000ff", "role": "authenticated"}', true);
select lives_ok($$update public.profiles set name = 'rewritten'$$,
  'the new account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.profiles$$,
  'the new account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');
select is_empty($$select * from public.profiles$$, 'a token with no profile reads no profile');

select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select is_empty($$select * from public.profiles$$, 'a token without a person reads no profile');

reset role;


-- Nothing above changed a row ------------------------------------------------
select results_eq(
  $$select user_id, role, status from public.profiles
    where user_id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2',
                      '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4')
    order by user_id$$,
  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid, 'member'::text, 'active'::text),
           ('00000000-0000-0000-0000-0000000000a2'::uuid, 'ebmb'::text,   'active'::text),
           ('00000000-0000-0000-0000-0000000000a3'::uuid, 'admin'::text,  'active'::text),
           ('00000000-0000-0000-0000-0000000000a4'::uuid, 'member'::text, 'deactivated'::text)$$,
  'no profile was changed or removed through a user token');

select * from finish();

rollback;
