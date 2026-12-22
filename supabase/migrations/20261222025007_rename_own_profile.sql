-- 20261222025007_rename_own_profile.sql
-- PBI-048.3 (#364): a person changes their own display name.
--
-- profiles has no update policy (0003_rls.sql), so nobody changes their own
-- profile with their own token: a policy could let them write a role or skip
-- the API's rule for a name. PATCH /api/account saves the name with the secret
-- key through rename_own_profile below, for the user id of the server-verified
-- session, never one from the request (ADR 0036). Only the secret key may run it.

-- rename_own_profile ------------------------------------------------------------------
-- Sets p_user_id's name to p_name and returns the saved name. It writes no other
-- column, so a role, status or email cannot change here. The API has already
-- trimmed the name and checked its length (updateAccountRequestDtoSchema).
-- Returns null when there is no such profile.
create function public.rename_own_profile(
  p_user_id uuid,
  p_name    text
) returns text
language sql
security invoker
set search_path = ''
as $$
  update public.profiles
     set name = p_name
   where user_id = p_user_id
  returning name;
$$;

comment on function public.rename_own_profile(uuid, text) is
  'Sets one person''s display name and nothing else. Called by the accounts module with rpc(), '
  'for the user id of the verified session (#364, ADR 0036).';

revoke execute on function public.rename_own_profile(uuid, text)
  from public, anon, authenticated;
grant execute on function public.rename_own_profile(uuid, text)
  to service_role;
