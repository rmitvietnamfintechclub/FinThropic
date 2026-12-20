-- 10_list_accounts.test.sql
-- PBI-015.6 (#246): list_accounts, the account list on the Admin screen. Only
-- the secret key (service_role) may run it; it returns the list's columns and
-- nothing else from auth.users. Every account here has "list-test" in its
-- email and the checks search for it, so accounts already in the database do
-- not change the counts.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'an.nguyen@list-test.example', '2026-12-10 08:00:00+00'),
  ('00000000-0000-0000-0000-0000000000b2', 'binh@list-test.example',      null),
  ('00000000-0000-0000-0000-0000000000b3', 'chi_100%@list-test.example',  '2026-12-11 09:00:00+00'),
  ('00000000-0000-0000-0000-0000000000b4', 'dung@list-test.example',      null);

-- Created one day apart, so the order is known: b4 newest, b1 oldest.
insert into public.profiles (user_id, name, email, role, status, semester, created_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'An Nguyen', 'an.nguyen@list-test.example', 'member', 'active',      '2026A', '2026-12-01 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000000b2', 'Binh Tran', 'binh@list-test.example',      'ebmb',   'active',      '2026A', '2026-12-02 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000000b3', 'Chi Le',    'chi_100%@list-test.example',  'admin',  'active',      null,    '2026-12-03 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000000b4', 'Dung Pham', 'dung@list-test.example',      'member', 'deactivated', '2026A', '2026-12-04 00:00:00+00');


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.list_accounts(text, text, text, integer, integer)', 'execute'),
  'a visitor cannot run list_accounts');
select ok(not has_function_privilege('authenticated', 'public.list_accounts(text, text, text, integer, integer)', 'execute'),
  'a signed-in token cannot run list_accounts, so no member reads other people''s emails through it');
select ok(has_function_privilege('service_role', 'public.list_accounts(text, text, text, integer, integer)', 'execute'),
  'the secret key runs list_accounts');
select is_definer('public', 'list_accounts', array['text', 'text', 'text', 'integer', 'integer'],
  'list_accounts is security definer, so it can read auth.users.last_sign_in_at');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000b1", "role": "authenticated"}', true);
select throws_ok(
  $$select * from public.list_accounts('', null, null, 20, 0)$$,
  '42501', null, 'a member''s token is refused when it tries');
reset role;


-- What it returns --------------------------------------------------------------------
set local role service_role;

select results_eq(
  -- proargnames is a catalog column (collation "C"), so the comparison names a collation.
  $$select array_to_string(proargnames, ', ') collate "default" from pg_proc
     where oid = 'public.list_accounts(text, text, text, integer, integer)'::regprocedure$$,
  $$values ('p_search, p_role, p_status, p_limit, p_offset, user_id, name, email, role, status, semester, created_at, last_sign_in_at, total'::text)$$,
  'it returns the list''s columns only: nothing else from auth.users, no password data');

select results_eq(
  $$select user_id, last_sign_in_at, total from public.list_accounts('list-test', null, null, 20, 0)$$,
  $$values ('00000000-0000-0000-0000-0000000000b4'::uuid, null::timestamptz, 4::bigint),
           ('00000000-0000-0000-0000-0000000000b3'::uuid, '2026-12-11 09:00:00+00'::timestamptz, 4::bigint),
           ('00000000-0000-0000-0000-0000000000b2'::uuid, null::timestamptz, 4::bigint),
           ('00000000-0000-0000-0000-0000000000b1'::uuid, '2026-12-10 08:00:00+00'::timestamptz, 4::bigint)$$,
  'every match, newest first, with when each person last signed in (null: never) and the total');


-- Search and filters -----------------------------------------------------------------
select results_eq(
  $$select name from public.list_accounts('NGUYEN', null, null, 20, 0)$$,
  $$values ('An Nguyen'::text)$$,
  'the search finds part of a name, any case');
select results_eq(
  $$select name from public.list_accounts('binh@list', null, null, 20, 0)$$,
  $$values ('Binh Tran'::text)$$,
  'and part of an email');
select results_eq(
  $$select name from public.list_accounts('_100%', null, null, 20, 0)$$,
  $$values ('Chi Le'::text)$$,
  '% and _ in a search are plain characters');
select is_empty(
  $$select name from public.list_accounts('list-test%', null, null, 20, 0)$$,
  'so % is not a wildcard: "list-test%" matches nobody');
select results_eq(
  $$select name from public.list_accounts('list-test', 'member', null, 20, 0)$$,
  $$values ('Dung Pham'::text), ('An Nguyen'::text)$$,
  'the role filter keeps only that role');
select results_eq(
  $$select name, total from public.list_accounts('list-test', null, 'deactivated', 20, 0)$$,
  $$values ('Dung Pham'::text, 1::bigint)$$,
  'the status filter keeps only that status, and the total counts the filtered list');
select results_eq(
  $$select name from public.list_accounts(p_search => 'list-test', p_status => 'active', p_limit => 20, p_offset => 0)$$,
  $$values ('Chi Le'::text), ('Binh Tran'::text), ('An Nguyen'::text)$$,
  'called by name as the app does, a filter left out means every value (here every role)');


-- Paging -----------------------------------------------------------------------------
select results_eq(
  $$select name, total from public.list_accounts('list-test', null, null, 2, 2)$$,
  $$values ('Binh Tran'::text, 4::bigint), ('An Nguyen'::text, 4::bigint)$$,
  'page 2 of 2 per page: the next two, and the total is still every match');
select is_empty(
  $$select * from public.list_accounts('list-test', null, null, 20, 40)$$,
  'a page after the last one is empty');
select is_empty(
  $$select * from public.list_accounts('nobody-has-this', null, null, 20, 0)$$,
  'no match: no rows');

reset role;

select * from finish();

rollback;
