-- 16_document_requests.test.sql
-- PBI-050.1 (#390): requests for a missing document.
-- Rule: an active member reads their own requests, an active Admin reads all,
-- everyone else none, and nobody writes with their own token. Only the secret
-- key creates one, from the person's own unanswered message. Each is deleted 6
-- months after it was sent.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(55);

-- Five people ------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'gone.admin@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test',     'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',       'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',      'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',       'member', 'deactivated'),
  ('00000000-0000-0000-0000-0000000000a5', 'Gone admin',  'gone.admin@example.test', 'admin',  'deactivated');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d1', 'fees.pdf', 'pdf', 'test390/fees.pdf', 'ebmb',
   '00000000-0000-0000-0000-0000000000a3', 'ready');

-- The member's chat: two turns, the first answered, the second not. The EBMB
-- member's: one turn without an answer, whose request id is the same as the
-- member's (a caller may send their own).
insert into public.conversations (id, user_id, title) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Fees'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2', 'Budget');

insert into public.messages (id, conversation_id, role, content, outcome, request_id, created_at) values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000000e1', 'user',
   'What is the fee?', null, null, '2026-12-01 03:00:00+00'),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-0000000000e1', 'assistant',
   'It is paid each semester.', 'answered', 'req-answered', '2026-12-01 03:00:05+00'),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000000e1', 'user',
   'Where is the camp?', null, null, '2026-12-01 03:01:00+00'),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-0000000000e1', 'assistant',
   'No information.', 'not_available', 'req-none', '2026-12-01 03:01:05+00'),
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000000e2', 'user',
   'What is the board budget?', null, null, '2026-12-02 03:00:00+00'),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000000e2', 'assistant',
   'No information.', 'not_available', 'req-none', '2026-12-02 03:00:05+00');


-- Creating a request: the secret key, for the session's user -------------------------
set local role service_role;

select results_eq(
  $$select is_new from public.create_document_request(
      '00000000-0000-0000-0000-0000000000a1', 'req-none', 'It is on the poster.')$$,
  $$values (true)$$, 'a request is created from the person''s own unanswered message');
select results_eq(
  $$select message_id, question, note, asked_at, status, created_at = now(),
           num_nonnulls(handler, taken_at, document_id, reason, closed_at)
      from public.document_requests where requester = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values ('00000000-0000-0000-0000-000000000104'::uuid, 'Where is the camp?'::text,
            'It is on the poster.'::text, '2026-12-01 03:01:00+00'::timestamptz, 'open'::text, true, 0)$$,
  'it copies the question just before that answer and its time, and is open with no handler');
select results_eq(
  $$select r.is_new, r.id = d.id
      from public.create_document_request(
             '00000000-0000-0000-0000-0000000000a1', 'req-none', 'Another note') r,
           public.document_requests d
     where d.message_id = '00000000-0000-0000-0000-000000000104'$$,
  $$values (false, true)$$, 'sending again answers with the first request');
select results_eq(
  $$select count(*)::int, min(note) from public.document_requests$$,
  $$values (1, 'It is on the poster.'::text)$$,
  'sending again makes no second request and keeps the first note');
select results_eq(
  $$select is_new from public.create_document_request('00000000-0000-0000-0000-0000000000a2', 'req-none')$$,
  $$values (true)$$, 'the same request id in someone else''s chat is their own request; the note is optional');
select results_eq(
  $$select question, note from public.document_requests
     where requester = '00000000-0000-0000-0000-0000000000a2'$$,
  $$values ('What is the board budget?'::text, null::text)$$,
  'it holds their question, not the other person''s');
select is_empty(
  $$select * from public.create_document_request('00000000-0000-0000-0000-0000000000a1', 'req-answered')$$,
  'an answer that had information gives no request');
select is_empty(
  $$select * from public.create_document_request('00000000-0000-0000-0000-0000000000a1', 'req-unknown')$$,
  'an unknown answer gives no request');
select is_empty(
  $$select * from public.create_document_request('00000000-0000-0000-0000-0000000000a3', 'req-none')$$,
  'nobody makes a request from someone else''s answer, not even an Admin');
select is((select count(*)::int from public.document_requests), 2,
  'the refused calls created nothing');

reset role;

select ok(not has_function_privilege(caller, 'public.create_document_request(uuid, text, text)', 'execute'),
          format('%s cannot run create_document_request', caller))
  from unnest(array['anon', 'authenticated']) as caller;
select is((select prosecdef from pg_proc where proname = 'create_document_request'), false,
  'create_document_request is security invoker (ADR 0036)');


-- What a request may hold --------------------------------------------------------------
-- A third request, for the deactivated member, to change below.
insert into public.document_requests (id, requester, question, asked_at) values
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000a4', 'Old question?', now());

prepare set_state(text, uuid, timestamptz, uuid, text, timestamptz) as
  update public.document_requests
     set status = $1, handler = $2, taken_at = $3, document_id = $4, reason = $5, closed_at = $6
   where id = '00000000-0000-0000-0000-0000000000f4';

select throws_ok(
  $$execute set_state('waiting', null, null, null, null, null)$$, '23514', null,
  'a status is open, taken, done or rejected');
select throws_ok(
  $$execute set_state('open', '00000000-0000-0000-0000-0000000000a3', now(), null, null, null)$$,
  '23514', null, 'an open request has no handler');
select throws_ok(
  $$execute set_state('taken', null, now(), null, null, null)$$,
  '23514', null, 'a taken request has a handler');
select throws_ok(
  $$execute set_state('taken', '00000000-0000-0000-0000-0000000000a3', null, null, null, null)$$,
  '23514', null, 'a taken request has the time it was taken');
select throws_ok(
  $$execute set_state('taken', '00000000-0000-0000-0000-0000000000a3', now(), null, 'Early', null)$$,
  '23514', null, 'a taken request has no result yet');
select lives_ok(
  $$execute set_state('taken', '00000000-0000-0000-0000-0000000000a3', now(), null, null, null)$$,
  'an open request can be taken');
select throws_ok(
  $$execute set_state('rejected', '00000000-0000-0000-0000-0000000000a3', now(), null, null, now())$$,
  '23514', null, 'a rejected request has a reason');
select throws_ok(
  $$execute set_state('rejected', '00000000-0000-0000-0000-0000000000a3', now(), null, '  ', now())$$,
  '23514', null, 'a reason of only spaces is no reason');
select throws_ok(
  $$execute set_state('rejected', '00000000-0000-0000-0000-0000000000a3', now(),
      '00000000-0000-0000-0000-0000000000d1', 'Board only', now())$$,
  '23514', null, 'a rejected request has no document');
select lives_ok(
  $$execute set_state('rejected', '00000000-0000-0000-0000-0000000000a3', now(), null, 'Board only', now())$$,
  'a taken request can be rejected with a reason');
select throws_ok(
  $$execute set_state('done', '00000000-0000-0000-0000-0000000000a3', now(),
      '00000000-0000-0000-0000-0000000000d1', null, now())$$,
  '23514', null, 'a done request has a reason');
select throws_ok(
  $$execute set_state('done', '00000000-0000-0000-0000-0000000000a3', now(),
      '00000000-0000-0000-0000-0000000000d1', 'It lists the fees', null)$$,
  '23514', null, 'a done request has the time it was closed');
select throws_ok(
  $$execute set_state('done', null, now(), '00000000-0000-0000-0000-0000000000d1', 'It lists the fees', now())$$,
  '23514', null, 'a done request has a handler');
select lives_ok(
  $$execute set_state('done', '00000000-0000-0000-0000-0000000000a3', now(),
      '00000000-0000-0000-0000-0000000000d1', 'It lists the fees', now())$$,
  'a taken request can be done with a document and a reason');

select throws_ok(
  $$insert into public.document_requests (requester, question, asked_at)
    values ('00000000-0000-0000-0000-0000000000a1', ' ', now())$$,
  '23514', null, 'a question is never empty');
select throws_ok(
  $$insert into public.document_requests (requester, question, asked_at)
    values ('00000000-0000-0000-0000-0000000000a1', repeat('a', 1001), now())$$,
  '23514', null, 'a question is at most 1000 characters, as in the chat');
select throws_ok(
  $$insert into public.document_requests (requester, question, note, asked_at)
    values ('00000000-0000-0000-0000-0000000000a1', 'Q', repeat('a', 501), now())$$,
  '23514', null, 'a note is at most 500 characters');


-- Visitor: no session ------------------------------------------------------------------
set local role anon;
select is_empty($$select * from public.document_requests$$, 'a visitor sees no request');
select throws_ok(
  $$insert into public.document_requests (requester, question, asked_at)
    values ('00000000-0000-0000-0000-0000000000a1', 'Q', now())$$,
  '42501', null, 'a visitor cannot send a request');
reset role;


-- Member --------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select results_eq($$select question from public.document_requests$$,
  $$values ('Where is the camp?'::text)$$, 'a member sees exactly their own request');
select is_empty(
  $$select * from public.document_requests where requester <> '00000000-0000-0000-0000-0000000000a1'$$,
  'a member cannot open someone else''s request (TC4)');
select throws_ok(
  $$insert into public.document_requests (requester, question, asked_at)
    values ('00000000-0000-0000-0000-0000000000a1', 'Made up', now())$$,
  '42501', null, 'a member cannot write a request with their own token, not even in their own name');
select throws_ok($$update public.document_requests set question = 'Changed'$$,
  '42501', null, 'a member cannot change a request');
select throws_ok($$delete from public.document_requests$$,
  '42501', null, 'a member cannot delete a request');
select throws_ok(
  $$select * from public.create_document_request('00000000-0000-0000-0000-0000000000a1', 'req-none')$$,
  '42501', null, 'a member cannot call the function with their own token');


-- EBMB member: no more than a member ------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select results_eq($$select question from public.document_requests$$,
  $$values ('What is the board budget?'::text)$$, 'an EBMB member sees exactly their own request');


-- Admin: reads all, writes through the API only ---------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select results_eq($$select question from public.document_requests order by question$$,
  $$values ('Old question?'::text), ('What is the board budget?'::text), ('Where is the camp?'::text)$$,
  'an Admin sees every request');
select throws_ok(
  $$update public.document_requests set status = 'taken',
      handler = '00000000-0000-0000-0000-0000000000a3', taken_at = now()$$,
  '42501', null, 'an Admin cannot take a request with their own token, which would skip the audit log');
select throws_ok(
  $$insert into public.document_requests (requester, question, asked_at)
    values ('00000000-0000-0000-0000-0000000000a3', 'Q', now())$$,
  '42501', null, 'an Admin cannot write a request with their own token');
select throws_ok($$delete from public.document_requests$$,
  '42501', null, 'an Admin cannot delete a request with their own token');


-- Deactivated accounts, with a token that has not expired yet -------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select is_empty($$select * from public.document_requests$$,
  'a deactivated member sees no request, not even their own');
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a5", "role": "authenticated"}', true);
select is_empty($$select * from public.document_requests$$, 'a deactivated Admin sees no request');
reset role;


-- When something a request points to is deleted -----------------------------------------------
delete from public.documents where id = '00000000-0000-0000-0000-0000000000d1';
select results_eq(
  $$select status, document_id, reason from public.document_requests
     where id = '00000000-0000-0000-0000-0000000000f4'$$,
  $$values ('done'::text, null::uuid, 'It lists the fees'::text)$$,
  'deleting the document keeps the closed request');
delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e1';
select results_eq(
  $$select message_id, question from public.document_requests
     where requester = '00000000-0000-0000-0000-0000000000a1'$$,
  $$values (null::uuid, 'Where is the camp?'::text)$$, 'deleting the chat keeps the request');
select throws_ok(
  $$delete from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a3'$$,
  '23503', null, 'the profile of an Admin who handled a request cannot be deleted');
delete from public.profiles where user_id = '00000000-0000-0000-0000-0000000000a2';
select is_empty(
  $$select * from public.document_requests where question = 'What is the board budget?'$$,
  'deleting a person''s profile deletes their requests');


-- Retention -----------------------------------------------------------------------------------
select results_eq(
  $$select schedule, command from cron.job where jobname = 'delete-expired-document-requests'$$,
  $$values ('10 20 * * *'::text, 'select public.delete_expired_document_requests()'::text)$$,
  'the job runs every night at 20:10 UTC');
select ok(not has_function_privilege(caller, 'public.delete_expired_document_requests()', 'execute'),
          format('%s cannot run delete_expired_document_requests', caller))
  from unnest(array['anon', 'authenticated', 'service_role']) as caller;

delete from public.document_requests;
insert into public.document_requests (requester, question, asked_at, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'Too old', now() - interval '7 months',
   now() - interval '6 months' - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a1', 'Asked long ago, sent later', now() - interval '7 months',
   now() - interval '6 months' + interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a1', 'New', now(), now());
select lives_ok($$select public.delete_expired_document_requests()$$, 'postgres runs the job');
select results_eq($$select question from public.document_requests order by question$$,
  $$values ('Asked long ago, sent later'::text), ('New'::text)$$,
  'only a request sent more than 6 months ago is deleted');

select * from finish();

rollback;
