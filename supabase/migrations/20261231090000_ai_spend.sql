-- 20261231090000_ai_spend.sql
-- PBI-053.2 (#559): what the AI has cost, for the Admin's spend figures
-- (AC3, AC4). The cost of each answer is saved in messages.cost_usd (#558);
-- this adds it up in the database, so the API never pages through every message.
--
-- Returns one row: the spend since p_month_start, and the spend over every
-- message still kept. A message without a cost (saved before #558, or a
-- question) counts as 0.
--
-- Known limit, accepted for the pilot (#559): a deleted conversation and the
-- 6-month cleanup (20261220170926) take their messages, and their cost, with
-- them, so "since launch" counts only the messages still kept.
--
-- Only the secret key may run it, behind withRole(["admin"]); it reads no
-- question or answer, only the cost and time of each message.
create function public.ai_spend(p_month_start timestamptz)
returns table (month_usd numeric, total_usd numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(m.cost_usd) filter (where m.created_at >= p_month_start), 0),
         coalesce(sum(m.cost_usd), 0)
    from public.messages m;
$$;

revoke execute on function public.ai_spend(timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend(timestamptz) to service_role;
