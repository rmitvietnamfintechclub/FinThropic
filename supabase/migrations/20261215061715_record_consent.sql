-- 20261215061715_record_consent.sql
-- PBI-016.1 (#108): saves when a person accepts the privacy notice.
--
-- profiles has no update policy (0003_rls.sql), so nobody changes their own
-- profile with their own token. POST /api/consent saves the time with the
-- secret key through record_consent below, for the user id of the
-- server-verified session, never one from the request (ADR 0036). Only the
-- secret key may run it.

-- record_consent --------------------------------------------------------------------
-- Saves p_at as p_user_id's consent time if none is saved yet, and returns the
-- time that is kept: the first acceptance counts, so accepting again changes
-- nothing. Two acceptances at once cannot both write: the second update waits
-- for the first, then finds consent_at already set and changes no row.
-- Returns null when there is no such profile.
create function public.record_consent(
  p_user_id uuid,
  p_at      timestamptz
) returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_consent_at timestamptz;
begin
  update public.profiles
     set consent_at = p_at
   where user_id = p_user_id
     and consent_at is null
  returning consent_at into v_consent_at;

  if v_consent_at is null then
    select consent_at into v_consent_at
      from public.profiles
     where user_id = p_user_id;
  end if;

  return v_consent_at;
end;
$$;

revoke execute on function public.record_consent(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_consent(uuid, timestamptz)
  to service_role;
