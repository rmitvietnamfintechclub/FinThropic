-- 10_record_consent.test.sql
-- PBI-016.1 (#108): record_consent saves when a person accepts the privacy
-- notice, and keeps the first time. Only the secret key (service_role) may run
-- it; POST /api/consent passes the user id of the server-verified session
-- (ADR 0036).
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',  'other@example.test',  'member', 'active');


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.record_consent(uuid, timestamptz)', 'execute'),
  'a visitor cannot run record_consent');
select ok(not has_function_privilege('authenticated', 'public.record_consent(uuid, timestamptz)', 'execute'),
  'a signed-in token cannot run record_consent, so nobody records consent for someone else');
select ok(has_function_privilege('service_role', 'public.record_consent(uuid, timestamptz)', 'execute'),
  'the secret key runs record_consent');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select throws_ok(
  $$select public.record_consent('00000000-0000-0000-0000-0000000000a2', now())$$,
  '42501', null, 'a member''s token is refused when it tries');
reset role;


-- The first acceptance is kept -------------------------------------------------------
set local role service_role;

select results_eq(
  $$select public.record_consent('00000000-0000-0000-0000-0000000000a1', '2026-12-09 06:50:35+00')$$,
  $$values ('2026-12-09 06:50:35+00'::timestamptz)$$,
  'the first acceptance saves its time and returns it');
select results_eq(
  $$select public.record_consent('00000000-0000-0000-0000-0000000000a1', '2026-12-10 01:00:00+00')$$,
  $$values ('2026-12-09 06:50:35+00'::timestamptz)$$,
  'accepting again returns the first time');
select results_eq(
  $$select consent_at from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values ('2026-12-09 06:50:35+00'::timestamptz)$$,
  'and the saved time does not move');
select results_eq(
  $$select consent_at from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a2'$$,
  $$values (null::timestamptz)$$,
  'nobody else''s consent changes');
select results_eq(
  $$select public.record_consent('00000000-0000-0000-0000-0000000000ff', now())$$,
  $$values (null::timestamptz)$$,
  'no profile: nothing is saved and it returns null');
select results_eq(
  $$select count(*)::int from public.profiles where consent_at is not null$$,
  $$values (1)$$,
  'only the one person''s consent was saved');

reset role;

select * from finish();

rollback;
