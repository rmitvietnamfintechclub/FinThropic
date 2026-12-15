-- 10_rls_member_isolation.test.sql
-- PBI-029.4 (#403), parent #399 (AC4, TC3): database-level horizontal isolation
-- between two active members with the same role ('member').
-- Proves TC3 of #399 at the database layer: Member B targeting Member A's
-- conversation id across read, rename, delete, message access, and
-- save_chat_turn sees nothing and changes nothing; Member A and Member B can
-- read, rename, and cascade-delete only their own conversations; monitoring
-- columns remain hidden from member tokens.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

-- Two active members, three conversations, and five messages (as db owner)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member-a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member-b@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member A', 'member-a@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Member B', 'member-b@example.test', 'member', 'active');

insert into public.conversations (id, user_id, title, updated_at) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'Member A primary',   '2026-01-01 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a2', 'Member B primary',   '2026-01-02 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'Member A to delete', '2026-01-03 00:00:00+00');

insert into public.messages
  (id, conversation_id, role, content, citations, rating, outcome, request_id,
   top_score, retrieved_chunk_ids, tokens_in, tokens_out, cost_usd, duration_ms)
values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1', 'user',
   'Member A question', '[]'::jsonb, null, null, null,
   null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000e1', 'assistant',
   'Member A answer [1].', '[{"number": 1}]'::jsonb, 1, 'answered', 'req-a1',
   0.85, array['00000000-0000-0000-0000-0000000000c1'::uuid], 120, 40, 0.000100, 450),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000e2', 'user',
   'Member B question', '[]'::jsonb, null, null, null,
   null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000e2', 'assistant',
   'Member B answer [1].', '[{"number": 1}]'::jsonb, null, 'answered', 'req-b1',
   0.88, array['00000000-0000-0000-0000-0000000000c2'::uuid], 130, 50, 0.000110, 480),
  ('00000000-0000-0000-0000-0000000000f5', '00000000-0000-0000-0000-0000000000e3', 'user',
   'Member A disposable question', '[]'::jsonb, null, null, null,
   null, null, null, null, null, null);


-- TC3 as Member B targeting Member A's conversation id (e1)
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);

-- 1
select is_empty(
  $$select id from public.conversations where id = '00000000-0000-0000-0000-0000000000e1'$$,
  'member B cannot read member A''s conversation by id');
-- 2
select results_eq(
  $$select id from public.conversations order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000e2'::uuid)$$,
  'member B lists only their own conversation');
-- 3
select is_empty(
  $$select id from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e1'$$,
  'member B cannot read member A''s messages by conversation id');
-- 4
select results_eq(
  $$select id, conversation_id, role, content, citations, rating, outcome, request_id
      from public.messages order by id$$,
  $$values
    ('00000000-0000-0000-0000-0000000000f3'::uuid, '00000000-0000-0000-0000-0000000000e2'::uuid,
     'user'::text, 'Member B question'::text, '[]'::jsonb, null::smallint, null::text, null::text),
    ('00000000-0000-0000-0000-0000000000f4'::uuid, '00000000-0000-0000-0000-0000000000e2'::uuid,
     'assistant'::text, 'Member B answer [1].'::text, '[{"number": 1}]'::jsonb, null::smallint, 'answered'::text, 'req-b1'::text)$$,
  'member B reads all allowed columns of their own messages only');
-- 5..10: every admin monitoring column is denied to authenticated tokens
select throws_ok($$select top_score from public.messages$$,
  '42501', null, 'member B cannot select top_score');
select throws_ok($$select retrieved_chunk_ids from public.messages$$,
  '42501', null, 'member B cannot select retrieved_chunk_ids');
select throws_ok($$select tokens_in from public.messages$$,
  '42501', null, 'member B cannot select tokens_in');
select throws_ok($$select tokens_out from public.messages$$,
  '42501', null, 'member B cannot select tokens_out');
select throws_ok($$select cost_usd from public.messages$$,
  '42501', null, 'member B cannot select cost_usd');
select throws_ok($$select duration_ms from public.messages$$,
  '42501', null, 'member B cannot select duration_ms');

-- 11..13: Member B cannot rename, reassign, or delete Member A's conversation
select is_empty(
  $$update public.conversations set title = 'Hijacked'
     where id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  'member B cannot rename member A''s conversation');
select throws_ok(
  $$update public.conversations set user_id = '00000000-0000-0000-0000-0000000000a2'
     where id = '00000000-0000-0000-0000-0000000000e1'$$,
  '42501', null, 'member B cannot reassign member A''s conversation');
select is_empty(
  $$delete from public.conversations
     where id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  'member B cannot delete member A''s conversation');

-- 14..17: Member B cannot insert, update, rate, or delete Member A's messages
select throws_ok(
  $$insert into public.messages (conversation_id, role, content)
    values ('00000000-0000-0000-0000-0000000000e1', 'user', 'Injected by B')$$,
  '42501', null, 'member B cannot insert a message into member A''s conversation');
select is_empty(
  $$update public.messages set content = 'Tampered'
     where id = '00000000-0000-0000-0000-0000000000f1' returning id$$,
  'member B cannot update member A''s message content');
select is_empty(
  $$update public.messages set rating = -1
     where id = '00000000-0000-0000-0000-0000000000f2' returning id$$,
  'member B cannot rate member A''s answer');
select is_empty(
  $$delete from public.messages
     where conversation_id = '00000000-0000-0000-0000-0000000000e1' returning id$$,
  'member B cannot delete member A''s messages');

-- 18: Member B can rename their own conversation
select results_eq(
  $$update public.conversations set title = 'Member B renamed'
     where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  $$values ('00000000-0000-0000-0000-0000000000e2'::uuid)$$,
  'member B renames their own conversation');

reset role;

-- 19: save_chat_turn refuses Member B writing into Member A's conversation
set local role service_role;
select throws_ok(
  $$select public.save_chat_turn(
      p_user_id         => '00000000-0000-0000-0000-0000000000a2',
      p_question        => 'Cross-member question',
      p_answer          => 'Cross-member answer',
      p_citations       => '[]',
      p_outcome         => 'answered',
      p_request_id      => 'req-cross-member',
      p_conversation_id => '00000000-0000-0000-0000-0000000000e1')$$,
  'P0002', null, 'save_chat_turn rejects member B appending to member A''s conversation');
reset role;


-- Symmetric check: Member A cannot touch Member B's e2, and cascade-deletes own e3
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);

-- 20..23
select is_empty(
  $$select id from public.conversations where id = '00000000-0000-0000-0000-0000000000e2'$$,
  'member A cannot read member B''s conversation by id');
select is_empty(
  $$select id from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e2'$$,
  'member A cannot read member B''s messages by conversation id');
select is_empty(
  $$update public.conversations set title = 'Hijacked by A'
     where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'member A cannot rename member B''s conversation');
select is_empty(
  $$delete from public.conversations
     where id = '00000000-0000-0000-0000-0000000000e2' returning id$$,
  'member A cannot delete member B''s conversation');

-- 24: Member A deletes own conversation e3 (which has message f5)
select results_eq(
  $$delete from public.conversations
     where id = '00000000-0000-0000-0000-0000000000e3' returning id$$,
  $$values ('00000000-0000-0000-0000-0000000000e3'::uuid)$$,
  'member A deletes their own conversation e3');

reset role;


-- Final state check as database owner
-- 25
select is_empty(
  $$select id from public.conversations where id = '00000000-0000-0000-0000-0000000000e3'$$,
  'member A''s deleted conversation e3 is gone');
-- 26
select is_empty(
  $$select id from public.messages where conversation_id = '00000000-0000-0000-0000-0000000000e3'$$,
  'deleting member A''s conversation cascades and removes its message f5');
-- 27
select results_eq(
  $$select id, user_id, title, updated_at from public.conversations
     where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2')
     order by id$$,
  $$values
    ('00000000-0000-0000-0000-0000000000e1'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid,
     'Member A primary'::text, '2026-01-01 00:00:00+00'::timestamptz),
    ('00000000-0000-0000-0000-0000000000e2'::uuid, '00000000-0000-0000-0000-0000000000a2'::uuid,
     'Member B renamed'::text, '2026-01-02 00:00:00+00'::timestamptz)$$,
  'member A''s e1 is untouched and member B''s e2 kept its rename without changing updated_at');
-- 28
select results_eq(
  $$select id, conversation_id, content, rating from public.messages
     where conversation_id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2')
     order by id$$,
  $$values
    ('00000000-0000-0000-0000-0000000000f1'::uuid, '00000000-0000-0000-0000-0000000000e1'::uuid, 'Member A question'::text, null::smallint),
    ('00000000-0000-0000-0000-0000000000f2'::uuid, '00000000-0000-0000-0000-0000000000e1'::uuid, 'Member A answer [1].'::text, 1::smallint),
    ('00000000-0000-0000-0000-0000000000f3'::uuid, '00000000-0000-0000-0000-0000000000e2'::uuid, 'Member B question'::text, null::smallint),
    ('00000000-0000-0000-0000-0000000000f4'::uuid, '00000000-0000-0000-0000-0000000000e2'::uuid, 'Member B answer [1].'::text, null::smallint)$$,
  'member A''s and member B''s surviving messages are completely unchanged');

select * from finish();

rollback;
