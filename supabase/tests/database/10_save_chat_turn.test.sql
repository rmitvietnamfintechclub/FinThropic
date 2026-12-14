-- 10_save_chat_turn.test.sql
-- PBI-029.1 (#400): save_chat_turn saves a question and its answer in one
-- transaction. Only the secret key (service_role) may run it; the chat route
-- passes the user id of the server-verified session.
-- TC1 of #399: asking twice gives one conversation, four messages, and the
-- title of the first question.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',  'other@example.test',  'member', 'active');

-- The other member's conversation, last active a year ago.
insert into public.conversations (id, user_id, title, updated_at) values
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2', 'Theirs',
   now() - interval '1 year');


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.save_chat_turn(uuid, text, text, jsonb, text, text, uuid, text)', 'execute'),
  'a visitor cannot run save_chat_turn');
select ok(not has_function_privilege('authenticated', 'public.save_chat_turn(uuid, text, text, jsonb, text, text, uuid, text)', 'execute'),
  'a signed-in token cannot run save_chat_turn, so a member cannot forge an answer through it');
select ok(has_function_privilege('service_role', 'public.save_chat_turn(uuid, text, text, jsonb, text, text, uuid, text)', 'execute'),
  'the secret key runs save_chat_turn');


-- TC1: the first question starts a conversation, the second adds to it ---------------
set local role service_role;

select lives_ok(
  $$select public.save_chat_turn(
      p_user_id   => '00000000-0000-0000-0000-0000000000a1',
      p_question  => 'What is the fee?',
      p_answer    => 'The fee is paid each semester [1].',
      p_citations => '[{"number": 1, "chunkId": "00000000-0000-0000-0000-0000000000c1", "documentName": "handbook.pdf", "page": 3}]',
      p_outcome         => 'answered',
      p_request_id      => 'req-first',
      p_title     => 'What is the fee?')$$,
  'the first question starts a conversation');

select results_eq(
  $$select title from public.conversations where user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values ('What is the fee?'::text)$$,
  'one conversation, titled from the first question');

select lives_ok(
  $$select public.save_chat_turn(
      p_user_id         => '00000000-0000-0000-0000-0000000000a1',
      p_question        => 'When is it due?',
      p_answer          => 'At the start of each semester.',
      p_citations       => '[]',
      p_outcome         => 'not_available',
      p_request_id      => 'req-second',
      p_conversation_id => (select id from public.conversations
                             where user_id = '00000000-0000-0000-0000-0000000000a1'),
      p_title           => 'ignored for an existing conversation')$$,
  'the second question goes into the same conversation');

select results_eq(
  $$select count(*)::int from public.conversations where user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values (1)$$,
  'still one conversation');
select results_eq(
  $$select title from public.conversations where user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values ('What is the fee?'::text)$$,
  'the title stays the first question''s');
select results_eq(
  $$select m.role, m.content from public.messages m
      join public.conversations c on c.id = m.conversation_id
     where c.user_id = '00000000-0000-0000-0000-0000000000a1'
     order by m.created_at$$,
  $$values ('user'::text, 'What is the fee?'::text),
           ('assistant'::text, 'The fee is paid each semester [1].'::text),
           ('user'::text, 'When is it due?'::text),
           ('assistant'::text, 'At the start of each semester.'::text)$$,
  'four messages, each question before its answer');
select results_eq(
  $$select m.citations from public.messages m
      join public.conversations c on c.id = m.conversation_id
     where c.user_id = '00000000-0000-0000-0000-0000000000a1' and m.role = 'assistant'
     order by m.created_at$$,
  $$values ('[{"number": 1, "chunkId": "00000000-0000-0000-0000-0000000000c1", "documentName": "handbook.pdf", "page": 3}]'::jsonb),
           ('[]'::jsonb)$$,
  'each answer keeps its citations');
select results_eq(
  $$select m.role, m.outcome, m.request_id from public.messages m
      join public.conversations c on c.id = m.conversation_id
     where c.user_id = '00000000-0000-0000-0000-0000000000a1'
     order by m.created_at$$,
  $$values ('user'::text, null::text, null::text),
           ('assistant'::text, 'answered'::text, 'req-first'::text),
           ('user'::text, null::text, null::text),
           ('assistant'::text, 'not_available'::text, 'req-second'::text)$$,
  'each answer keeps its outcome and request id (#401); a question has neither');


-- Someone else's or an unknown conversation: nothing is saved ----------------------
select throws_ok(
  $$select public.save_chat_turn(
      p_user_id         => '00000000-0000-0000-0000-0000000000a1',
      p_question        => 'Injected question',
      p_answer          => 'Injected answer',
      p_citations       => '[]',
      p_outcome         => 'answered',
      p_request_id      => 'req-injected',
      p_conversation_id => '00000000-0000-0000-0000-0000000000e2')$$,
  'P0002', null, 'a turn cannot go into someone else''s conversation');
select throws_ok(
  $$select public.save_chat_turn(
      p_user_id         => '00000000-0000-0000-0000-0000000000a1',
      p_question        => 'Lost question',
      p_answer          => 'Lost answer',
      p_citations       => '[]',
      p_outcome         => 'answered',
      p_request_id      => 'req-lost',
      p_conversation_id => '00000000-0000-0000-0000-0000000000ff')$$,
  'P0002', null, 'a turn cannot go into a conversation that does not exist (or was deleted)');
select results_eq(
  $$select count(m.id)::int, max(c.updated_at) < now() - interval '11 months'
      from public.messages m right join public.conversations c on c.id = m.conversation_id
     where c.id = '00000000-0000-0000-0000-0000000000e2'$$,
  $$values (0, true)$$,
  'the other member''s conversation got no message and kept its date');


-- All or nothing ---------------------------------------------------------------------
select throws_ok(
  $$select public.save_chat_turn(
      p_user_id   => '00000000-0000-0000-0000-0000000000a2',
      p_question  => 'A question',
      p_answer    => 'An answer',
      p_citations => '{"not": "an array"}',
      p_outcome         => 'answered',
      p_request_id      => 'req-bad',
      p_title     => 'Bad citations')$$,
  '23514', null, 'an answer that cannot be saved raises');
select results_eq(
  $$select count(*)::int from public.conversations where title = 'Bad citations'$$,
  $$values (0)$$,
  'and leaves no conversation behind: the question is not saved without its answer');
select throws_ok(
  $$select public.save_chat_turn(
      p_user_id    => '00000000-0000-0000-0000-0000000000a2',
      p_question   => 'A question',
      p_answer     => 'An answer',
      p_citations  => '[]',
      p_outcome    => 'answered',
      p_request_id => 'not a plain id; drop table',
      p_title      => 'Bad request id')$$,
  '23514', null, 'a request id must have the shape withErrorHandler keeps (letters, digits, -; up to 64)');

reset role;


-- The member reads the saved turn with their own token ----------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select results_eq(
  $$select count(*)::int from public.messages$$,
  $$values (4)$$,
  'the member reads the four messages with their own token');
select results_eq(
  $$select outcome, request_id from public.messages where role = 'assistant' order by created_at$$,
  $$values ('answered'::text, 'req-first'::text), ('not_available'::text, 'req-second'::text)$$,
  'and the outcome and request id of each answer, to reopen it (#401)');
reset role;

select * from finish();

rollback;
