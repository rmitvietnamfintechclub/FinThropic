-- 20261228105934_document_requests.sql
-- PBI-050.1 (#390): requests for a missing document. When the chatbot has no
-- answer, a member asks the Admins for the document; one Admin takes the
-- request and closes it with a document or a reason. Plan and the Project
-- Leader's OK are in #390.
--
-- Reading is by Row Level Security. Writing is the server's alone, so nobody
-- can skip the API and its audit log with their own token:
--   * a request is created by create_document_request below, which only the
--     secret key may run (ADR 0036);
--   * taking and closing (#391) use the secret key behind withRole(["admin"]).


-- document_requests (module: requests) ----------------------------------------------
create table public.document_requests (
  id           uuid primary key default gen_random_uuid(),
  -- Delete rule: cascade. The question is personal data and goes with the person.
  requester    uuid not null references public.profiles (user_id) on delete cascade,
  -- The answer that had no information. Unique: one request per answer, so
  -- sending twice makes one.
  -- Delete rule: set null. Deleting the chat does not withdraw the request.
  message_id   uuid references public.messages (id) on delete set null,
  -- A copy, so the request still reads after the chat is deleted.
  question     text not null,
  note         text,
  -- When the question was asked in the chat; created_at is when the request was sent.
  asked_at     timestamptz not null,
  created_at   timestamptz not null default now(),
  status       text not null default 'open',
  -- Delete rule: restrict. Who handled a request is history we keep.
  handler      uuid references public.profiles (user_id) on delete restrict,
  taken_at     timestamptz,
  -- Delete rule: set null. Deleting the document later keeps the request.
  document_id  uuid references public.documents (id) on delete set null,
  reason       text,
  closed_at    timestamptz,
  constraint document_requests_message_id_key unique (message_id),
  -- 1000 is CHAT_QUESTION_MAX_LENGTH in web/src/contracts/chat.dto.ts.
  constraint document_requests_question_check
    check (btrim(question) <> '' and char_length(question) <= 1000),
  constraint document_requests_note_check
    check (btrim(note) <> '' and char_length(note) <= 500),
  constraint document_requests_reason_check
    check (btrim(reason) <> '' and char_length(reason) <= 500),
  constraint document_requests_status_check
    check (status in ('open', 'taken', 'done', 'rejected')),
  -- What each status must and must not have. A done request may have no
  -- document: it can be deleted later (above), so the API asks for it on closing.
  constraint document_requests_state_check check (
    case status
      when 'open' then
        num_nonnulls(handler, taken_at, document_id, reason, closed_at) = 0
      when 'taken' then
        num_nulls(handler, taken_at) = 0 and num_nonnulls(document_id, reason, closed_at) = 0
      when 'done' then
        num_nulls(handler, taken_at, reason, closed_at) = 0
      when 'rejected' then
        num_nulls(handler, taken_at, reason, closed_at) = 0 and document_id is null
    end
  )
);

-- A member's own list, newest first, and the policy below.
create index document_requests_requester_idx
  on public.document_requests (requester, created_at desc);


-- Row Level Security ----------------------------------------------------------------
alter table public.document_requests enable row level security, force row level security;

-- current_user_level() is null for a deactivated account (0005_read_by_level.sql).
create policy document_requests_select_own
  on public.document_requests
  for select
  to authenticated
  using (requester = (select auth.uid()) and (select public.current_user_level()) is not null);

-- An active Admin reads every request. The profile read here is the person's
-- own row, which profiles_select_own allows.
create policy document_requests_select_admin
  on public.document_requests
  for select
  to authenticated
  using (
    exists (
      select 1
        from public.profiles p
       where p.user_id = (select auth.uid())
         and p.role = 'admin'
         and p.status = 'active'
    )
  );

-- No insert, update or delete policy (see the top). Supabase also grants those
-- privileges on every new table, so they are taken away as well.
revoke insert, update, delete, truncate on public.document_requests from anon, authenticated;


-- create_document_request -----------------------------------------------------------
-- Creates p_user_id's request from their own answer that carried p_request_id
-- and had no information. The question and its time come from the chat, never
-- from the caller. The newest such answer is used: a request id is not unique,
-- because a caller may send their own.
-- Returns one row: the request's id, and whether this call created it. Sending
-- again returns the first request with is_new false, and changes nothing.
-- Returns no row when that person has no such answer.
create function public.create_document_request(
  p_user_id    uuid,
  p_request_id text,
  p_note       text default null
) returns table (id uuid, is_new boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_answer_id  uuid;
  v_question   text;
  v_asked_at   timestamptz;
  v_id         uuid;
begin
  select a.id, q.content, q.created_at
    into v_answer_id, v_question, v_asked_at
    from public.messages a
    join public.conversations c on c.id = a.conversation_id
   -- The question of an answer is the last one before it (save_chat_turn).
   cross join lateral (
     select m.content, m.created_at
       from public.messages m
      where m.conversation_id = a.conversation_id
        and m.role = 'user'
        and m.created_at < a.created_at
      order by m.created_at desc
      limit 1
   ) q
   where c.user_id = p_user_id
     and a.request_id = p_request_id
     and a.role = 'assistant'
     and a.outcome = 'not_available'
   order by a.created_at desc
   limit 1;

  if v_answer_id is null then
    return;
  end if;

  insert into public.document_requests as r (requester, message_id, question, note, asked_at)
  values (p_user_id, v_answer_id, v_question, p_note, v_asked_at)
  on conflict on constraint document_requests_message_id_key do nothing
  returning r.id into v_id;

  if v_id is not null then
    return query select v_id, true;
  else
    return query
      select r.id, false from public.document_requests r where r.message_id = v_answer_id;
  end if;
end;
$$;

revoke execute on function public.create_document_request(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.create_document_request(uuid, text, text)
  to service_role;


-- Retention ---------------------------------------------------------------------------
-- A request keeps a copy of a member's question, and the privacy notice promises
-- 6 months for questions, so each request is deleted 6 months after it was sent,
-- whatever its status. Runs like delete_expired_chat_history (20261220170926):
-- pg_cron calls it as postgres, and nothing else may.
create function public.delete_expired_document_requests()
returns void
language sql
set search_path = ''
as $$
  delete from public.document_requests where created_at < now() - interval '6 months';
$$;

revoke execute on function public.delete_expired_document_requests()
  from public, anon, authenticated, service_role;

-- 03:10 in Vietnam, after the chat history (03:00).
select cron.schedule(
  'delete-expired-document-requests',
  '10 20 * * *',
  'select public.delete_expired_document_requests()'
);
