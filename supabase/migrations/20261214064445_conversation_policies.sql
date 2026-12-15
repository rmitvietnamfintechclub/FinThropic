-- 20261214064445_conversation_policies.sql
-- PBI-029.1 (#400): a member reads their own conversations and the messages in
-- them, and the chat route saves each question and its answer.
--
-- Who may do what:
--   - A member, with their own token (createUserClient): reads their own
--     conversations and messages; renames and deletes their own conversations
--     (#401). Never writes a message: with their own token they could forge an
--     answer or the monitoring numbers (10_rls_messages.test.sql).
--   - The chat route, with the secret key: saves each turn through
--     save_chat_turn below, for the user id of the server-verified session.
--     Only the secret key may run it, the same pattern as the audit log and
--     replace_document_chunks (ADR 0005).
--   - A deactivated account sees nothing, not even its own conversations:
--     current_user_level() (0005) is null unless the profile is active.
--
-- auth.uid() and current_user_level() are wrapped in a sub-select so Postgres
-- evaluates them once per query instead of once per row.


-- conversations -----------------------------------------------------------------
create policy conversations_select_own
  on public.conversations
  for select
  to authenticated
  using (user_id = (select auth.uid()) and (select public.current_user_level()) is not null);

create policy conversations_update_own
  on public.conversations
  for update
  to authenticated
  using (user_id = (select auth.uid()) and (select public.current_user_level()) is not null)
  with check (user_id = (select auth.uid()));

create policy conversations_delete_own
  on public.conversations
  for delete
  to authenticated
  using (user_id = (select auth.uid()) and (select public.current_user_level()) is not null);

-- Supabase grants every privilege on a new table to anon and authenticated, and
-- Row Level Security then picks the rows. A member starts no conversation with
-- their own token (save_chat_turn does), and changes only its title: not its
-- owner, not its dates.
revoke insert, update on public.conversations from authenticated;
grant update (title) on public.conversations to authenticated;


-- messages ------------------------------------------------------------------------
-- The answer's request id (#401): reopening a conversation returns it with each
-- answer, and a rating (PBI-019) names an answer by it. Null on questions. The
-- same shape withErrorHandler keeps; a caller may send its own id, so it is not
-- unique, and a rating must look for it in the caller's own messages only.
alter table public.messages add column request_id text;
alter table public.messages
  add constraint messages_request_id_check check (request_id ~ '^[A-Za-z0-9-]{1,64}$');

create policy messages_select_own
  on public.messages
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
    and (select public.current_user_level()) is not null
  );

-- No insert, update or delete policy: a member writes no message (see above),
-- rating comes with PBI-019, and deleting a conversation removes its messages.
--
-- The monitoring numbers (PBI-036.1) are for admins only (docs/MODELS.md), and
-- Row Level Security picks rows, not columns. So a member's token reads only
-- these columns; asking for any other one, or for *, is refused (42501).
-- outcome and request_id are in the list: the member saw both in the reply, and
-- reopening a conversation shows them again (#401).
revoke select on public.messages from authenticated;
grant select (id, conversation_id, role, content, citations, rating, created_at, outcome, request_id)
  on public.messages to authenticated;


-- save_chat_turn --------------------------------------------------------------------
-- Saves one question and its answer in one transaction: all of it or nothing,
-- so a failure never leaves a question without its answer.
--   p_conversation_id left out (null): starts a conversation for p_user_id
--   titled p_title.
--   otherwise: adds to that conversation if it belongs to p_user_id, and moves
--   it to the top of the history (updated_at); p_title is not used. If it does
--   not belong to p_user_id (deleted, or someone else's), raises no_data_found
--   (P0002) and saves nothing.
-- The answer keeps its outcome ('answered' or 'not_available') and the request
-- id of the reply that carried it, so reopening shows it the same way (#401).
-- Returns the conversation id. The question gets the earlier created_at
-- (clock_timestamp, not the transaction's now()), so the two messages keep their
-- order. The two optional arguments come last, with defaults, so the generated
-- types mark them optional; the app calls it with named arguments.
create function public.save_chat_turn(
  p_user_id         uuid,
  p_question        text,
  p_answer          text,
  p_citations       jsonb,
  p_outcome         text,
  p_request_id      text,
  p_conversation_id uuid default null,
  p_title           text default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_conversation_id uuid;
begin
  if p_conversation_id is null then
    insert into public.conversations (user_id, title)
    values (p_user_id, p_title)
    returning id into v_conversation_id;
  else
    update public.conversations
       set updated_at = now()
     where id = p_conversation_id
       and user_id = p_user_id
    returning id into v_conversation_id;

    if v_conversation_id is null then
      raise exception 'conversation not found for this user'
        using errcode = 'no_data_found';
    end if;
  end if;

  insert into public.messages (conversation_id, role, content, created_at)
  values (v_conversation_id, 'user', p_question, clock_timestamp());

  insert into public.messages
    (conversation_id, role, content, citations, outcome, request_id, created_at)
  values
    (v_conversation_id, 'assistant', p_answer, p_citations, p_outcome, p_request_id, clock_timestamp());

  return v_conversation_id;
end;
$$;

revoke execute on function public.save_chat_turn(uuid, text, text, jsonb, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.save_chat_turn(uuid, text, text, jsonb, text, text, uuid, text)
  to service_role;
