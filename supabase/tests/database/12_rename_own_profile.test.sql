-- 12_rename_own_profile.test.sql
-- PBI-048.3 (#364): rename_own_profile changes one person's display name and
-- nothing else. Only the secret key (service_role) may run it; PATCH
-- /api/account passes the user id of the server-verified session (ADR 0036).
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');

insert into public.profiles (user_id, name, email, role, status, semester, consent_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active', '2026C',
   '2026-12-09 06:50:35+00'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',  'other@example.test',  'member', 'active', '2026C', null);

-- Both rows as they were, to compare every column except the name.
create temporary table before_rename as
  select user_id, to_jsonb(p) - 'name' as other_columns from public.profiles p;


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.rename_own_profile(uuid, text)', 'execute'),
  'a visitor cannot run rename_own_profile');
select ok(not has_function_privilege('authenticated', 'public.rename_own_profile(uuid, text)', 'execute'),
  'a signed-in token cannot run rename_own_profile, so nobody renames someone else');
select ok(has_function_privilege('service_role', 'public.rename_own_profile(uuid, text)', 'execute'),
  'the secret key runs rename_own_profile');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select throws_ok(
  $$select public.rename_own_profile('00000000-0000-0000-0000-0000000000a2', 'Renamed')$$,
  '42501', null, 'a member''s token is refused when it tries');
reset role;


-- Only that person's name changes ----------------------------------------------------
set local role service_role;

select results_eq(
  $$select public.rename_own_profile('00000000-0000-0000-0000-0000000000a1', 'Nguyễn Văn An')$$,
  $$values ('Nguyễn Văn An'::text)$$,
  'it returns the saved name, with its Vietnamese marks');
select results_eq(
  $$select public.rename_own_profile('00000000-0000-0000-0000-0000000000ff', 'Nobody')$$,
  $$values (null::text)$$,
  'no profile: nothing is saved and it returns null');

reset role;

select results_eq(
  $$select name from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values ('Nguyễn Văn An'::text)$$,
  'the name is saved');
select results_eq(
  $$select name from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a2'$$,
  $$values ('Other'::text)$$,
  'nobody else''s name changes');
select is_empty(
  $$select 1 from public.profiles p join before_rename b using (user_id)
     where to_jsonb(p) - 'name' is distinct from b.other_columns$$,
  'the email, role, status and every other column stay as they were');

select * from finish();

rollback;
