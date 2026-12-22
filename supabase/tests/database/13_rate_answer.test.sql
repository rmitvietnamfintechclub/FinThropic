-- 13_rate_answer.test.sql
-- PBI-060.6 (#495): rate_answer sets the rating of one person's own answer and
-- nothing else. Only the secret key (service_role) may run it; POST
-- /api/ratings passes the user id of the server-verified session (ADR 0036).
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');

insert into public.conversations (id, user_id, title) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'Fee'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'Fee');

-- The same request id in both people's chats, and on a question.
insert into public.messages (id, conversation_id, role, content, request_id) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'user',      'Q', 'req-1'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'assistant', 'A', 'req-1'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c1', 'assistant', 'A', 'req-2'),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c2', 'assistant', 'A', 'req-1');

create temporary table before_rating as
  select id, to_jsonb(m) - 'rating' as other_columns from public.messages m;


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.rate_answer(uuid, text, integer)', 'execute'),
  'a visitor cannot run rate_answer');
select ok(not has_function_privilege('authenticated', 'public.rate_answer(uuid, text, integer)', 'execute'),
  'a signed-in token cannot run rate_answer, so nobody rates for someone else');
select ok(has_function_privilege('service_role', 'public.rate_answer(uuid, text, integer)', 'execute'),
  'the secret key runs rate_answer');
select is((select prosecdef from pg_proc where oid = 'public.rate_answer(uuid, text, integer)'::regprocedure),
  false, 'it is security invoker');


-- Only that person's answer changes --------------------------------------------------
set local role service_role;

select is(public.rate_answer('00000000-0000-0000-0000-0000000000a1', 'req-1', 1),
  true, 'a person rates their own answer');
select is(public.rate_answer('00000000-0000-0000-0000-0000000000a2', 'req-2', 1),
  false, 'someone else''s answer is not found');
select is(public.rate_answer('00000000-0000-0000-0000-0000000000a1', 'req-9', 1),
  false, 'an unknown answer is not found');
select throws_ok(
  $$select public.rate_answer('00000000-0000-0000-0000-0000000000a1', 'req-1', 5)$$,
  '23514', null, 'only -1 and 1 are ratings');

reset role;

select results_eq(
  $$select id::text, rating::int from public.messages
     where id::text like '00000000-0000-0000-0000-0000000000d%' order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000d1', null::int),
           ('00000000-0000-0000-0000-0000000000d2', 1),
           ('00000000-0000-0000-0000-0000000000d3', null),
           ('00000000-0000-0000-0000-0000000000d4', null)$$,
  'only the answer has the rating: not the question, not the other person''s answer');

do $$ begin
  perform public.rate_answer('00000000-0000-0000-0000-0000000000a1', 'req-1', -1);
end $$;
select is((select rating::int from public.messages where id = '00000000-0000-0000-0000-0000000000d2'),
  -1, 'rating again replaces the first rating');

select is_empty(
  $$select m.id from public.messages m join before_rating b on b.id = m.id
     where b.other_columns is distinct from to_jsonb(m) - 'rating'$$,
  'no other column changed');

select * from finish();

rollback;
