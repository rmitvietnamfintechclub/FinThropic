-- 10_rls_messages.test.sql
-- PBI-018.3 (#115), policies from PBI-029.1 (#400): Row Level Security on
-- public.messages, case by case.
-- Rule: an active person reads the messages of their own conversations, and
-- only the columns a member may see: the monitoring numbers are for admins
-- (docs/MODELS.md). Nobody writes, rates or deletes a message with their own
-- token: the chat route saves each turn with the secret key (save_chat_turn),
-- so nobody can forge an answer. Rating comes with PBI-019, which updates
-- these checks. A visitor and a deactivated account read nothing.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

-- Four people, three conversations and four messages, as the database owner ----
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'member', 'deactivated');

insert into public.conversations (id, user_id) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000a4');

insert into public.messages (id, conversation_id, role, content, cost_usd) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1', 'user',      'What is the fee?',               null),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000e1', 'assistant', 'The fee is paid each semester.', 0.000120),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000e2', 'user',      'What did the board approve?',    null),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000e4', 'user',      'An old question',                null);


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.messages set content = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.messages$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.messages$$, 'a visitor sees no message');
select throws_ok(
  $$insert into public.messages (conversation_id, role, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'user', 'Injected')$$,
  '42501', null, 'a visitor cannot add a message');
select is_empty($$update public.messages set rating = -1 returning id$$,
  'a visitor cannot rate a message');
select is_empty($$delete from public.messages returning id$$,
  'a visitor cannot delete a message');

reset role;


-- Member: owns e1 (f1, f2) ------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.messages set content = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.messages$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq(
  $$select id, role, content from public.messages order by created_at, id$$,
  $$values ('00000000-0000-0000-0000-0000000000f1'::uuid, 'user'::text, 'What is the fee?'::text),
           ('00000000-0000-0000-0000-0000000000f2'::uuid, 'assistant'::text, 'The fee is paid each semester.'::text)$$,
  'a member reads exactly the messages of their own conversation');
select is_empty(
  $$select id from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e2'$$,
  'a member never reads a message from someone else''s conversation');
select throws_ok($$select cost_usd from public.messages$$,
  '42501', null, 'a member cannot read the monitoring numbers, even on their own answer');
select throws_ok($$select * from public.messages$$,
  '42501', null, 'a member cannot read every column with *');

select throws_ok(
  $$insert into public.messages (conversation_id, role, content)
    values ('00000000-0000-0000-0000-0000000000e2', 'user', 'Injected')$$,
  '42501', null, 'a member cannot add a message to someone else''s conversation');
select throws_ok(
  $$insert into public.messages (conversation_id, role, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'assistant', 'Fake answer')$$,
  '42501', null, 'a member cannot write an assistant answer');
select throws_ok(
  $$insert into public.messages (conversation_id, role, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'user', 'Typed straight into the table')$$,
  '42501', null, 'a member cannot add even a question with their own token');
select is_empty(
  $$update public.messages set rating = 1
    where id = '00000000-0000-0000-0000-0000000000f3' returning id$$,
  'a member cannot rate a message in someone else''s conversation');
select is_empty(
  $$update public.messages set rating = 1
    where id = '00000000-0000-0000-0000-0000000000f2' returning id$$,
  'no rating policy yet (PBI-019): a member cannot rate even their own answer');
select is_empty(
  $$delete from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'a member cannot delete messages from someone else''s conversation');
select is_empty(
  $$delete from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  'a member cannot delete single messages, even their own (deleting the conversation removes them)');


-- EBMB member (owns e2) and admin (owns none) ---------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.messages set content = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.messages$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select results_eq($$select id from public.messages$$,
  $$values ('00000000-0000-0000-0000-0000000000f3'::uuid)$$,
  'an EBMB member reads exactly the messages of their own conversation');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.messages set content = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.messages$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select id from public.messages$$,
  'an admin token reads no member''s messages');


-- Deactivated account: owns e4 (f4) ----------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.messages set content = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.messages$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select id from public.messages$$,
  'a deactivated account reads no message, not even its own');

reset role;


-- Nothing above changed a message ----------------------------------------------
select results_eq(
  $$select id, content, rating from public.messages
    where conversation_id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2',
                              '00000000-0000-0000-0000-0000000000e4')
    order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000f1'::uuid, 'What is the fee?'::text, null::smallint),
           ('00000000-0000-0000-0000-0000000000f2'::uuid, 'The fee is paid each semester.'::text, null::smallint),
           ('00000000-0000-0000-0000-0000000000f3'::uuid, 'What did the board approve?'::text, null::smallint),
           ('00000000-0000-0000-0000-0000000000f4'::uuid, 'An old question'::text, null::smallint)$$,
  'no message was added, changed, rated or removed through a user token');

select * from finish();

rollback;
