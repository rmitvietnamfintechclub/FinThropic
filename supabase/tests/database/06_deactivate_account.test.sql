-- 06_deactivate_account.test.sql
-- PBI-015.2 (#106): deactivate_account sets the status and deletes the
-- person's sessions together, keeps their history, refuses the actor's own
-- account and an actor who is not an active Admin, and only service_role may
-- execute it. Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- Five people, inserted as the database owner ----------------------------------
--   a1 Admin (the actor), a2 second Admin, a3 member to deactivate,
--   a4 member who must not be touched, a5 Admin already deactivated.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin2@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'other@example.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin',        'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Second Admin', 'admin2@example.test', 'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Member',       'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Other',        'other@example.test',  'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a5', 'Gone Admin',   'gone@example.test',   'admin',  'deactivated');

-- The member is signed in on two devices; the other member on one.
insert into auth.sessions (id, user_id) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000a4');

insert into auth.refresh_tokens (token, user_id, session_id, revoked) values
  ('test-refresh-1', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000f1', false),
  ('test-refresh-2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000f2', false);

insert into public.conversations (id, user_id, title) values
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a3', 'Membership fee');

-- Who may call it, and how it runs ---------------------------------------------
select is(has_function_privilege('anon', 'public.deactivate_account(uuid,uuid)', 'execute'),
  false, 'anon cannot execute deactivate_account');
select is(has_function_privilege('authenticated', 'public.deactivate_account(uuid,uuid)', 'execute'),
  false, 'authenticated cannot execute deactivate_account');
select is(has_function_privilege('service_role', 'public.deactivate_account(uuid,uuid)', 'execute'),
  true, 'service_role can execute deactivate_account');
select is((select prosecdef from pg_proc where oid = 'public.deactivate_account(uuid,uuid)'::regprocedure),
  true, 'it is security definer, so it can reach auth.sessions');
select is((select proconfig from pg_proc where oid = 'public.deactivate_account(uuid,uuid)'::regprocedure),
  array['search_path=""'], 'its search_path is empty');

-- Refusals change nothing ----------------------------------------------------------
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  'own_account', 'an Admin cannot deactivate themselves');
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a3'),
  'not_admin', 'a member cannot deactivate anyone');
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a5'),
  'not_admin', 'a deactivated Admin cannot deactivate anyone');
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000a1'),
  'not_found', 'an unknown id is not found');
select results_eq(
  $$select user_id::text, status from public.profiles
     where user_id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3',
                       '00000000-0000-0000-0000-0000000000a4')
     order by user_id$$,
  $$values ('00000000-0000-0000-0000-0000000000a1', 'active'),
           ('00000000-0000-0000-0000-0000000000a3', 'active'),
           ('00000000-0000-0000-0000-0000000000a4', 'active')$$,
  'the refused calls changed no status');
select is((select count(*)::int from auth.sessions where user_id in (
             '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4')),
  3, 'the refused calls deleted no session');

-- Deactivating a member ----------------------------------------------------------
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1'),
  'deactivated', 'an Admin deactivates a member');
select is((select status from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a3'),
  'deactivated', 'the member''s status is deactivated');
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a3'),
  0, 'both of the member''s sessions are gone');
select is((select count(*)::int from auth.refresh_tokens where user_id = '00000000-0000-0000-0000-0000000000a3'),
  0, 'their refresh tokens went with the sessions');
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a4'),
  1, 'another person''s session is untouched');
select is((select count(*)::int from public.conversations where user_id = '00000000-0000-0000-0000-0000000000a3'),
  1, 'the member''s conversation is kept (AC3)');

-- Again, after the person signed in straight to Supabase -------------------------
insert into auth.sessions (id, user_id) values
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a3');
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1'),
  'already_deactivated', 'a second call reports nothing to change');
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a3'),
  0, 'but still deletes a session made since');

-- Two Admins deactivating each other: the second call comes too late -----------
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1'),
  'deactivated', 'an Admin can deactivate another Admin');
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'),
  'not_admin', 'the Admin just deactivated cannot deactivate the other one back');
select is((select status from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1'),
  'active', 'so one active Admin is always left');

-- As service_role, the role the app uses ------------------------------------------
set local role service_role;
select is(public.deactivate_account('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1'),
  'deactivated', 'service_role can deactivate through the function');
reset role;
select is((select count(*)::int from auth.sessions where user_id = '00000000-0000-0000-0000-0000000000a4'),
  0, 'and the function deleted the session that service_role itself could not');

select * from finish();

rollback;
