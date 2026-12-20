-- 20261215074536_list_accounts.sql
-- PBI-015.6 (#246): the account list on the Admin screen.
--
-- Each account needs when the person last signed in, which only auth.users
-- keeps, and service_role has no select on auth.users. So the list is one
-- function that joins profiles with auth.users.last_sign_in_at, filters,
-- counts and pages in one query. security definer: it runs as the migration's
-- owner, who may read auth.users. It returns only the columns of the list,
-- never anything else from auth.users (no password data).
--
-- Called by the accounts module with the secret key (rpc), behind
-- withRole(["admin"]) (ADR 0005: an Admin request). Only the secret key may
-- run it.
--
--   p_search  part of the name or email, any case; '' for everyone. Matched
--             with strpos, not LIKE, so % and _ are plain characters.
--   p_role    'member', 'ebmb' or 'admin'; null for every role.
--   p_status  'active' or 'deactivated'; null for every status.
--   p_limit   the most rows to return (one page).
--   p_offset  the rows to skip.
-- Each has a default, so a caller leaves out a filter it does not need (and
-- supabase gen types marks those arguments optional).
--
-- Newest first (created_at, then user_id, so a row never shows on two pages).
-- total, on every row, is how many accounts match in all: count(*) over ()
-- is counted before limit and offset cut the page.
create function public.list_accounts(
  p_search text    default '',
  p_role   text    default null,
  p_status text    default null,
  p_limit  integer default 20,
  p_offset integer default 0
) returns table (
  user_id         uuid,
  name            text,
  email           text,
  role            text,
  status          text,
  semester        text,
  created_at      timestamptz,
  last_sign_in_at timestamptz,
  total           bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id,
         p.name,
         p.email,
         p.role,
         p.status,
         p.semester,
         p.created_at,
         u.last_sign_in_at,
         count(*) over () as total
    from public.profiles p
    left join auth.users u on u.id = p.user_id
   where (p_search = ''
          or strpos(lower(p.name), lower(p_search)) > 0
          or strpos(lower(p.email), lower(p_search)) > 0)
     and (p_role is null or p.role = p_role)
     and (p_status is null or p.status = p_status)
   order by p.created_at desc, p.user_id desc
   limit p_limit
  offset p_offset;
$$;

comment on function public.list_accounts(text, text, text, integer, integer) is
  'The account list on the Admin screen: profiles with auth.users.last_sign_in_at, filtered, '
  'newest first, one page, with the total that match. Called by the accounts module with rpc() (#246).';

revoke execute on function public.list_accounts(text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_accounts(text, text, text, integer, integer)
  to service_role;
