-- 10_rls_conversations.test.sql
-- PBI-018.3 (#115), policies from PBI-029.1 (#400): Row Level Security on
-- public.conversations, case by case.
-- Rule: an active person reads, renames and deletes their own conversations,
-- and nobody else's. Nobody starts one with their own token: the chat route
-- does, with the secret key (save_chat_turn, 10_save_chat_turn.test.sql). A
-- rename changes the title only. A visitor and a deactivated account see
-- nothing, not even their own.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

-- Four people and four conversations, inserted as the database owner ------------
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

insert into public.conversations (id, user_id, title) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Membership fee'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2', 'Board budget'),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000a4', 'Old question'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000a1', 'To delete');
-- A date in the past, so a rename that moved it would show (#401).
update public.conversations set updated_at = '2026-01-01 00:00:00+00'
 where id = '00000000-0000-0000-0000-0000000000e1';


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.conversations$$, 'a visitor sees no conversation');
select throws_ok(
  $$insert into public.conversations (user_id) values ('00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a visitor cannot start a conversation');
select is_empty($$update public.conversations set title = 'Changed' returning id$$,
  'a visitor cannot rename a conversation');
select is_empty($$delete from public.conversations returning id$$,
  'a visitor cannot delete a conversation');

reset role;


-- Member: owns e1 and e5 -------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);

select results_eq(
  $$select id from public.conversations order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000e1'::uuid), ('00000000-0000-0000-0000-0000000000e5'::uuid)$$,
  'a member sees exactly their own conversations');
select is_empty(
  $$select * from public.conversations where user_id <> '00000000-0000-0000-0000-0000000000a1'$$,
  'a member never sees someone else''s conversation');

select throws_ok(
  $$insert into public.conversations (user_id) values ('00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a member cannot start a conversation with their own token, not even in their own name');
select throws_ok(
  $$insert into public.conversations (user_id) values ('00000000-0000-0000-0000-0000000000a2')$$,
  '42501', null, 'a member cannot start a conversation in someone else''s name');

select results_eq(
  $$update public.conversations set title = 'Renamed'
    where id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  $$values ('00000000-0000-0000-0000-0000000000e1'::uuid)$$,
  'a member renames their own conversation');
select is_empty(
  $$update public.conversations set title = 'Renamed'
    where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'a member cannot rename someone else''s conversation');
select throws_ok(
  $$update public.conversations set user_id = '00000000-0000-0000-0000-0000000000a1'
    where id = '00000000-0000-0000-0000-0000000000e2'$$,
  '42501', null, 'a member cannot take over someone else''s conversation');
select throws_ok(
  $$update public.conversations set user_id = '00000000-0000-0000-0000-0000000000a2'
    where id = '00000000-0000-0000-0000-0000000000e1'$$,
  '42501', null, 'a member cannot give their own conversation to someone else');
select throws_ok(
  $$update public.conversations set updated_at = now() - interval '1 year'
    where id = '00000000-0000-0000-0000-0000000000e1'$$,
  '42501', null, 'a member cannot change a conversation''s dates');

select is_empty(
  $$delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'a member cannot delete someone else''s conversation');
select results_eq(
  $$delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e5' returning id$$,
  $$values ('00000000-0000-0000-0000-0000000000e5'::uuid)$$,
  'a member deletes their own conversation');


-- EBMB member: owns e2 -------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);

select results_eq($$select id from public.conversations$$,
  $$values ('00000000-0000-0000-0000-0000000000e2'::uuid)$$,
  'an EBMB member sees exactly their own conversation');
select is_empty(
  $$select * from public.conversations where user_id <> '00000000-0000-0000-0000-0000000000a2'$$,
  'an EBMB member never sees someone else''s conversation');


-- Admin: owns none; an admin does not read members' chats ---------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.conversations$$,
  'an admin token sees no member''s conversation');
select is_empty(
  $$delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  'an admin token cannot delete a member''s conversation');


-- Deactivated account: owns e4 ------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.conversations$$,
  'a deactivated account sees no conversation, not even its own');
select is_empty(
  $$update public.conversations set title = 'Renamed'
    where id = '00000000-0000-0000-0000-0000000000e4' returning id$$,
  'a deactivated account cannot rename its own conversation');
select is_empty(
  $$delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e4' returning id$$,
  'a deactivated account cannot delete its own conversation');

reset role;


-- Only the member's own rename and delete changed anything ----------------------------
select results_eq(
  $$select id, user_id, title from public.conversations
    where id::text like '00000000-0000-0000-0000-0000000000e_' order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000e1'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid, 'Renamed'::text),
           ('00000000-0000-0000-0000-0000000000e2'::uuid, '00000000-0000-0000-0000-0000000000a2'::uuid, 'Board budget'::text),
           ('00000000-0000-0000-0000-0000000000e4'::uuid, '00000000-0000-0000-0000-0000000000a4'::uuid, 'Old question'::text)$$,
  'only the member''s own rename and delete went through');
select results_eq(
  $$select updated_at from public.conversations where id = '00000000-0000-0000-0000-0000000000e1'$$,
  $$values ('2026-01-01 00:00:00+00'::timestamptz)$$,
  'renaming keeps the date, so the conversation keeps its place in the history (#401)');

select * from finish();

rollback;
