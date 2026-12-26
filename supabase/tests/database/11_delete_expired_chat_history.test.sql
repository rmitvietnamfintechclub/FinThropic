-- 11_delete_expired_chat_history.test.sql
-- PBI-058.1 (#328): the nightly job deletes each message 6 months after it was
-- written, then the conversations left empty, as the privacy notice says (#109).
-- A conversation that loses a message loses its title too, the first question.
-- Only postgres (pg_cron) may run it. Runs in a transaction that is rolled back.
-- now() is the same all through a transaction, so the job's cutoff is exactly
-- now() - 6 months here.

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member', 'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',  'other@example.test',  'member', 'active');

-- created_at and updated_at as save_chat_turn leaves them: created when the
-- first turn was saved, updated when the last one was.
insert into public.conversations (id, user_id, title, created_at, updated_at) values
  -- e1: old and new messages.
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'What is the fee?',
   now() - interval '8 months', now() - interval '1 month'),
  -- e2: only old messages.
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a1', 'Old question',
   now() - interval '7 months', now() - interval '7 months'),
  -- e3: never had a message, older than 6 months.
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', null,
   now() - interval '7 months', now() - interval '7 months'),
  -- e4: one turn just inside 6 months.
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000a1', 'Recent enough',
   now() - interval '6 months' + interval '1 day', now() - interval '6 months' + interval '1 day'),
  -- e5: never had a message, newer than 6 months.
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000a1', null,
   now() - interval '1 month', now() - interval '1 month'),
  -- e6: old, no messages, but a turn is being saved into it right now
  -- (save_chat_turn has set updated_at, its messages are not committed yet).
  ('00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000000a1', 'Picked up again',
   now() - interval '7 months', now()),
  -- e8: the same, with an old message. This is all the job sees of a turn being
  -- saved: updated_at is new, the new messages are not visible.
  ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000a1', 'Expired first question',
   now() - interval '7 months', now()),
  -- e7: someone else's, all new.
  ('00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000a2', 'Theirs',
   now() - interval '2 months', now() - interval '2 months');

insert into public.messages
  (id, conversation_id, role, content, rating, outcome, top_score, tokens_in, tokens_out, cost_usd, duration_ms, created_at)
values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000000e1', 'user', 'What is the fee?',
   null, null, null, null, null, null, null, now() - interval '8 months'),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-0000000000e1', 'assistant', 'Paid each semester.',
   1, 'answered', 0.8, 100, 20, 0.001, 900, now() - interval '8 months'),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000000e1', 'user', 'When is it due?',
   null, null, null, null, null, null, null, now() - interval '1 month'),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-0000000000e1', 'assistant', 'At the start.',
   null, 'answered', 0.7, 90, 10, 0.001, 800, now() - interval '1 month'),
  -- 6 months and 1 day old.
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000000e2', 'user', 'Old question',
   null, null, null, null, null, null, null, now() - interval '6 months' - interval '1 day'),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000000e2', 'assistant', 'Old answer.',
   -1, 'not_available', 0.1, 50, 5, 0.0005, 400, now() - interval '6 months' - interval '1 day'),
  -- 6 months less 1 day old, rated and with its numbers.
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-0000000000e4', 'user', 'Recent enough',
   null, null, null, null, null, null, null, now() - interval '6 months' + interval '1 day'),
  ('00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-0000000000e4', 'assistant', 'Kept.',
   1, 'answered', 0.9, 120, 30, 0.002, 1000, now() - interval '6 months' + interval '1 day'),
  ('00000000-0000-0000-0000-000000000801', '00000000-0000-0000-0000-0000000000e8', 'user', 'Expired first question',
   null, null, null, null, null, null, null, now() - interval '7 months'),
  ('00000000-0000-0000-0000-000000000701', '00000000-0000-0000-0000-0000000000e7', 'user', 'Their question',
   null, null, null, null, null, null, null, now() - interval '2 months');

-- Data the job must not touch, all older than 6 months.
insert into public.documents (id, name, file_type, storage_path, owner, created_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'handbook.pdf', 'pdf', 'test/handbook.pdf',
   '00000000-0000-0000-0000-0000000000a1', now() - interval '1 year');
insert into public.audit_logs (id, actor, action, target, time) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1', 'account.deactivate',
   '00000000-0000-0000-0000-0000000000a2', now() - interval '1 year');


-- Who may run it ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.delete_expired_chat_history()', 'execute'),
  'a visitor cannot run the job');
select ok(not has_function_privilege('authenticated', 'public.delete_expired_chat_history()', 'execute'),
  'a signed-in token cannot run the job');
select ok(not has_function_privilege('service_role', 'public.delete_expired_chat_history()', 'execute'),
  'the secret key cannot run the job either: nothing in the app calls it');


-- The schedule -----------------------------------------------------------------------
select has_extension('pg_cron', 'pg_cron is enabled');
select results_eq(
  $$select schedule, command from cron.job where jobname = 'delete-expired-chat-history'$$,
  $$values ('0 20 * * *'::text, 'select public.delete_expired_chat_history()'::text)$$,
  'the job runs every day at 20:00 UTC, 03:00 in Vietnam');
select results_eq(
  $$select schedule from cron.job where jobname = 'delete-old-cron-run-history'$$,
  $$values ('30 20 * * *'::text)$$,
  'the run history clean-up runs every day half an hour later');
select matches(
  (select command from cron.job where jobname = 'delete-old-cron-run-history'),
  'cron\.job_run_details.*30 days',
  'the clean-up keeps 30 days of run history');


-- Run it -------------------------------------------------------------------------------
select lives_ok($$select public.delete_expired_chat_history()$$, 'the job runs');


-- Messages ----------------------------------------------------------------------------
select is_empty(
  $$select 1 from public.messages where id in (
      '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000102',
      '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202')$$,
  'messages 6 months and 1 day old, or older, are deleted with their numbers and rating');
select results_eq(
  $$select rating, outcome, top_score, tokens_in, tokens_out, cost_usd, duration_ms
      from public.messages where id = '00000000-0000-0000-0000-000000000402'$$,
  $$values (1::smallint, 'answered'::text, 0.9::double precision, 120, 30, 0.002::numeric(10, 6), 1000)$$,
  'an answer 6 months less 1 day old is kept, with its numbers and rating');
select results_eq(
  $$select id from public.messages
     where conversation_id = '00000000-0000-0000-0000-0000000000e1' order by created_at, id$$,
  $$values ('00000000-0000-0000-0000-000000000103'::uuid), ('00000000-0000-0000-0000-000000000104'::uuid)$$,
  'a conversation with old and new messages keeps only the new ones');


-- Conversations -----------------------------------------------------------------------
select is_empty(
  $$select 1 from public.conversations where id = '00000000-0000-0000-0000-0000000000e2'$$,
  'a conversation whose messages were all old is deleted');
select is_empty(
  $$select 1 from public.conversations where id = '00000000-0000-0000-0000-0000000000e3'$$,
  'an empty conversation older than 6 months is deleted');
select isnt_empty(
  $$select 1 from public.conversations where id = '00000000-0000-0000-0000-0000000000e5'$$,
  'an empty conversation newer than 6 months is kept');
select isnt_empty(
  $$select 1 from public.conversations where id = '00000000-0000-0000-0000-0000000000e6'$$,
  'an old empty conversation that a turn is being saved into (updated_at now) is kept');
select results_eq(
  $$select title from public.conversations where id = '00000000-0000-0000-0000-0000000000e1'$$,
  $$values ('Earlier conversation'::text)$$,
  'a conversation that lost its first question is retitled');
select results_eq(
  $$select title from public.conversations where id = '00000000-0000-0000-0000-0000000000e8'$$,
  $$values ('Earlier conversation'::text)$$,
  'so is one whose newer turn is still being saved, which the job cannot see yet');
select results_eq(
  $$select updated_at = now() - interval '1 month' from public.conversations
     where id = '00000000-0000-0000-0000-0000000000e1'$$,
  $$values (true)$$,
  'retitling leaves updated_at alone, so the conversation keeps its place in the history');
select results_eq(
  $$select title from public.conversations where id = '00000000-0000-0000-0000-0000000000e4'$$,
  $$values ('Recent enough'::text)$$,
  'a conversation that lost nothing keeps its title');


-- Everything else ---------------------------------------------------------------------
select results_eq(
  $$select c.title, count(m.id)::int from public.conversations c
      left join public.messages m on m.conversation_id = c.id
     where c.user_id = '00000000-0000-0000-0000-0000000000a2' group by c.title$$,
  $$values ('Theirs'::text, 1)$$,
  'another member''s newer conversation is untouched');
select results_eq(
  $$select count(*)::int from public.profiles
     where user_id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2')$$,
  $$values (2)$$,
  'profiles are untouched');
select isnt_empty(
  $$select 1 from public.documents where id = '00000000-0000-0000-0000-0000000000d1'$$,
  'documents are untouched, however old');
select isnt_empty(
  $$select 1 from public.audit_logs where id = '00000000-0000-0000-0000-0000000000f1'$$,
  'audit_logs are untouched, however old');


-- Running it again --------------------------------------------------------------------
select lives_ok($$select public.delete_expired_chat_history()$$, 'the job runs a second time');
select results_eq(
  $$select (select count(*)::int from public.conversations where user_id = '00000000-0000-0000-0000-0000000000a1'),
           (select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
             where c.user_id = '00000000-0000-0000-0000-0000000000a1')$$,
  $$values (5, 4)$$,
  'a second run changes nothing: 5 conversations and 4 messages are left');

select * from finish();

rollback;
