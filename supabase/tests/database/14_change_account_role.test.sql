-- 14_change_account_role.test.sql
-- PBI-060.7 (#496): change_account_role changes one person's role and nothing
-- else, refuses the actor's own account and an actor who is not an active
-- Admin, and only service_role may run it. Rolled back at the end.

begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

--   a1 Admin (the actor), a2 second Admin, a3 member, a5 Admin already deactivated.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin2@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin',        'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Second Admin', 'admin2@example.test', 'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Member',       'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a5', 'Gone Admin',   'gone@example.test',   'admin',  'deactivated');

create temporary table before_change as
  select user_id, role, to_jsonb(p) - 'role' as other_columns from public.profiles p;
grant select on before_change to service_role;

-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.change_account_role(uuid, text, uuid)', 'execute'),
  'a visitor cannot run it');
select ok(not has_function_privilege('authenticated', 'public.change_account_role(uuid, text, uuid)', 'execute'),
  'a signed-in token cannot run it, so nobody promotes themselves');
select is((select prosecdef from pg_proc
            where oid = 'public.change_account_role(uuid, text, uuid)'::regprocedure),
  false, 'it is security invoker');

set local role service_role;

-- Refusals change nothing ------------------------------------------------------------
select is(public.change_account_role('00000000-0000-0000-0000-0000000000a1', 'member', '00000000-0000-0000-0000-0000000000a1'),
  'own_account', 'an Admin cannot change their own role');
select is(public.change_account_role('00000000-0000-0000-0000-0000000000a2', 'member', '00000000-0000-0000-0000-0000000000a3'),
  'not_admin', 'a member cannot change a role');
select is(public.change_account_role('00000000-0000-0000-0000-0000000000a3', 'admin', '00000000-0000-0000-0000-0000000000a5'),
  'not_admin', 'a deactivated Admin cannot change a role');
select is(public.change_account_role('00000000-0000-0000-0000-0000000000e9', 'ebmb', '00000000-0000-0000-0000-0000000000a1'),
  'not_found', 'an unknown id is not found');
select throws_ok(
  $$select public.change_account_role('00000000-0000-0000-0000-0000000000a3', 'owner', '00000000-0000-0000-0000-0000000000a1')$$,
  '23514', null, 'a role that does not exist is refused');
select is_empty(
  $$select user_id from public.profiles p join before_change b using (user_id) where p.role <> b.role$$,
  'the refused calls changed no role');

-- A change ---------------------------------------------------------------------------
select is(public.change_account_role('00000000-0000-0000-0000-0000000000a3', 'ebmb', '00000000-0000-0000-0000-0000000000a1'),
  'changed', 'an Admin changes a member to EBMB');
select results_eq(
  $$select p.user_id::text, p.role from public.profiles p join before_change b using (user_id) where p.role <> b.role$$,
  $$values ('00000000-0000-0000-0000-0000000000a3', 'ebmb')$$,
  'only that person''s role changed');
select is_empty(
  $$select p.user_id from public.profiles p join before_change b on b.user_id = p.user_id
     where b.other_columns is distinct from to_jsonb(p) - 'role'$$,
  'no other column changed');

-- Two Admins changing each other: the second call comes too late ----------------------
do $$ begin
  perform public.change_account_role('00000000-0000-0000-0000-0000000000a2', 'member', '00000000-0000-0000-0000-0000000000a1');
end $$;
select is(public.change_account_role('00000000-0000-0000-0000-0000000000a1', 'member', '00000000-0000-0000-0000-0000000000a2'),
  'not_admin', 'an Admin just changed to member cannot change the other one, so one Admin is left');

reset role;

select * from finish();

rollback;
