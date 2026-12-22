-- 20261222065738_rate_answer.sql
-- PBI-060.6 (#495): saves a member's thumbs up or down on an answer.
--
-- Members have no update right on messages (20261214064445): with one they could
-- also write the text of an answer. POST /api/ratings saves the rating with the
-- secret key through rate_answer below, for the user id of the server-verified
-- session, never one from the request (ADR 0036). Only the secret key may run it.

-- rate_answer -----------------------------------------------------------------------
-- Sets the rating (-1 or 1; messages_rating_check refuses the rest) on the answer
-- that carried p_request_id, in p_user_id's own conversations only: a request id
-- is not unique, because a caller may send their own. Rating again replaces the
-- earlier rating. Returns false when that person has no such answer.
create function public.rate_answer(
  p_user_id    uuid,
  p_request_id text,
  p_rating     integer
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.messages m
     set rating = p_rating
    from public.conversations c
   where c.id = m.conversation_id
     and c.user_id = p_user_id
     and m.role = 'assistant'
     and m.request_id = p_request_id;
  return found;
end;
$$;

revoke execute on function public.rate_answer(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.rate_answer(uuid, text, integer)
  to service_role;
