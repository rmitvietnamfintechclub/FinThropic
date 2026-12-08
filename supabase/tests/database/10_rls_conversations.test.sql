-- 10_rls_conversations.test.sql
-- PBI-018.3 (#115): Row Level Security on public.conversations, case by case.
-- Rule today: no policy, so no user token reads or writes a conversation, not
-- even its owner's. Two kinds of check below:
--   - always true: nobody reads or changes someone else's conversation, and a
--     visitor reads nothing;
--   - true until the chat feature adds its own policy (PBI-010): a person does
--     not see even their own conversation. That PR updates these checks.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

-- Four people and two conversations, inserted as the database owner ------------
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
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000a4', 'Old question');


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


-- Member -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty(
  $$select * from public.conversations where user_id <> '00000000-0000-0000-0000-0000000000a1'$$,
  'a member never sees someone else''s conversation');
select is_empty($$select * from public.conversations$$,
  'no policy yet: a member does not see even their own conversation');
select throws_ok(
  $$insert into public.conversations (user_id) values ('00000000-0000-0000-0000-0000000000a2')$$,
  '42501', null, 'a member cannot start a conversation in someone else''s name');
select is_empty(
  $$update public.conversations set user_id = '00000000-0000-0000-0000-0000000000a1'
    where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'a member cannot take over someone else''s conversation');
select is_empty(
  $$delete from public.conversations where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'a member cannot delete someone else''s conversation');


-- EBMB member ----------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty(
  $$select * from public.conversations where user_id <> '00000000-0000-0000-0000-0000000000a2'$$,
  'an EBMB member never sees someone else''s conversation');
select is_empty($$select * from public.conversations$$,
  'no policy yet: an EBMB member does not see even their own conversation');


-- Admin: an admin does not read members' chats ------------------------------------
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


-- Deactivated account ------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.conversations set title = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.conversations$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.conversations$$,
  'a deactivated account sees no conversation, not even its own');

reset role;


-- Nothing above changed a conversation -------------------------------------------
select results_eq(
  $$select id, user_id, title from public.conversations
    where id::text like '00000000-0000-0000-0000-0000000000e_' order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000e1'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid, 'Membership fee'::text),
           ('00000000-0000-0000-0000-0000000000e2'::uuid, '00000000-0000-0000-0000-0000000000a2'::uuid, 'Board budget'::text),
           ('00000000-0000-0000-0000-0000000000e4'::uuid, '00000000-0000-0000-0000-0000000000a4'::uuid, 'Old question'::text)$$,
  'no conversation was changed or removed through a user token');

select * from finish();

rollback;
