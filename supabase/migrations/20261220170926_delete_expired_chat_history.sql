-- 20261220170926_delete_expired_chat_history.sql
-- PBI-058.1 (#328): the privacy notice (#109) says "We keep your conversations
-- and the numbers about each answer for 6 months, then delete them." This job
-- does that, every night. Plan and the Project Leader's OK are in #328.
--
-- The rule: each message is deleted 6 months after it was written (its own
-- created_at), so nothing is kept longer than the notice says, even in a
-- conversation someone keeps using. The monitoring numbers and the rating are
-- columns of messages, so they go with it. A conversation is deleted once it
-- has no messages left and is older than 6 months.
--
-- How it runs: Supabase Cron (the pg_cron extension, preloaded on local and
-- hosted Supabase) calls the function below as postgres, which bypasses Row
-- Level Security, at 03:00 Vietnam time (20:00 UTC: pg_cron runs in UTC). No
-- API route, secret or Vercel setting. Run history: cron.job_run_details
-- (docs/OPERATIONS.md).

create extension if not exists pg_cron;


-- delete_expired_chat_history ---------------------------------------------------------
-- One transaction: all three steps or none.
--   1. Every conversation that is about to lose a message gets the title
--      'Earlier conversation'. Messages expire oldest first, so losing any
--      message means losing the first question, and the title is that question
--      cut short (chat.service.ts). A renamed title is reset too: the database
--      cannot tell it apart, and it may still hold the question.
--      It does not ask whether newer messages exist: a turn being saved right
--      now is not visible here yet, so its conversation would keep the expired
--      question for good. One with only old messages goes in step 3 anyway.
--      updated_at is left alone, so the conversation keeps its place in the
--      history list.
--   2. Messages older than 6 months are deleted.
--   3. Conversations older than 6 months with no messages left are deleted:
--      the ones emptied by step 2, and ones that never had a message.
--      updated_at must be old too. save_chat_turn sets it when it adds a turn,
--      so a turn saved while this runs keeps its conversation (Postgres
--      re-checks a row another transaction changed before deleting it). A turn
--      for a conversation already deleted is refused by save_chat_turn
--      (no_data_found), the same as one deleted by its owner.
-- security invoker: only postgres, the owner, may run it (grants below), and
-- the job runs as postgres.
create function public.delete_expired_chat_history()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - interval '6 months';
begin
  update public.conversations c
     set title = 'Earlier conversation'
   where c.title is distinct from 'Earlier conversation'
     and exists (
       select 1 from public.messages m
        where m.conversation_id = c.id and m.created_at < v_cutoff
     );

  delete from public.messages
   where created_at < v_cutoff;

  delete from public.conversations c
   where c.created_at < v_cutoff
     and c.updated_at < v_cutoff
     and not exists (
       select 1 from public.messages m where m.conversation_id = c.id
     );
end;
$$;

comment on function public.delete_expired_chat_history() is
  'Deletes messages older than 6 months, then conversations older than 6 months with none left; '
  'a conversation that loses a message is retitled ''Earlier conversation''. '
  'Run nightly by pg_cron (#328).';

-- Supabase grants execute on a new function to anon, authenticated and
-- service_role by name, so revoking from public alone is not enough. Nobody
-- calls it from the app: not even the secret key may run it.
revoke execute on function public.delete_expired_chat_history()
  from public, anon, authenticated, service_role;


-- Schedules ---------------------------------------------------------------------------
-- Scheduling a name that already exists replaces that job, so a later migration
-- can change either schedule the same way.
select cron.schedule(
  'delete-expired-chat-history',
  '0 20 * * *',
  'select public.delete_expired_chat_history()'
);

-- pg_cron never deletes its own run history, not even when a job is removed.
-- Keep 30 days of it, half an hour after the job above.
select cron.schedule(
  'delete-old-cron-run-history',
  '30 20 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '30 days'$$
);
