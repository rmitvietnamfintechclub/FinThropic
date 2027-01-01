-- 19_ai_spend.test.sql
-- PBI-053.2 (#559): the AI spend this month and since launch.
-- Rule: only the secret key runs ai_spend; it adds up messages.cost_usd, this
-- month from the given start, and a message without a cost counts as 0.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000559', 'spend@example.test');
insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-000000000559', 'Spend', 'spend@example.test', 'member', 'active');
insert into public.conversations (id, user_id, title) values
  ('00000000-0000-0000-0000-0000000005e9', '00000000-0000-0000-0000-000000000559', 'Spend');

select is((select month_usd from public.ai_spend('2026-12-01T00:00:00+07:00')), 0::numeric,
  'with no messages, the spend this month is 0');
select is((select total_usd from public.ai_spend('2026-12-01T00:00:00+07:00')), 0::numeric,
  'with no messages, the spend since launch is 0');

-- TC3: answers totalling USD 21, 6 of them last month. A question has no cost.
insert into public.messages (conversation_id, role, content, created_at, cost_usd, request_id, outcome) values
  ('00000000-0000-0000-0000-0000000005e9', 'user',      'Q', '2026-11-20T10:00:00+07:00', null,  null, null),
  ('00000000-0000-0000-0000-0000000005e9', 'assistant', 'A', '2026-11-20T10:00:01+07:00', 6,     'r1', 'answered'),
  -- One second before the month starts in Vietnam: still last month.
  ('00000000-0000-0000-0000-0000000005e9', 'assistant', 'A', '2026-11-30T23:59:59+07:00', 0,     'r2', 'answered'),
  ('00000000-0000-0000-0000-0000000005e9', 'assistant', 'A', '2026-12-01T00:00:00+07:00', 10.5,  'r3', 'answered'),
  ('00000000-0000-0000-0000-0000000005e9', 'assistant', 'A', '2026-12-30T09:00:00+07:00', 4.5,   'r4', 'not_available'),
  ('00000000-0000-0000-0000-0000000005e9', 'assistant', 'A', '2026-12-30T09:05:00+07:00', null,  'r5', 'answered');

select is((select month_usd from public.ai_spend('2026-12-01T00:00:00+07:00')), 15::numeric,
  'the spend this month counts messages from the start of the month on');
select is((select total_usd from public.ai_spend('2026-12-01T00:00:00+07:00')), 21::numeric,
  'the spend since launch counts every message kept (TC3: USD 21)');

select ok(not has_function_privilege(caller, 'public.ai_spend(timestamptz)', 'execute'),
          format('%s cannot run ai_spend', caller))
  from unnest(array['anon', 'authenticated']) as caller;
select ok(has_function_privilege('service_role', 'public.ai_spend(timestamptz)', 'execute'),
  'the secret key can run ai_spend');

select * from finish();

rollback;
