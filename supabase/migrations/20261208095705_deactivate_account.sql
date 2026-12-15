-- 20261208095705_deactivate_account.sql
-- PBI-015.2 (#106): an Admin deactivates an account. In one transaction the
-- profile becomes 'deactivated' and every session of that person is deleted,
-- so there is never a deactivated person with live sessions, or the reverse.
-- Rows are never deleted: the person's conversations and history stay (AC3).
--
-- Why delete sessions instead of banning the user (tried on local Supabase,
-- see #106): deleting auth.sessions makes Supabase Auth refuse the person's
-- access tokens at once (403 session_not_found) and removes their refresh
-- tokens with them (on delete cascade), on every device. A ban does that too,
-- but then sign-in answers user_banned even for a wrong password, which tells
-- anyone with the public anon key that the email has an account.
--
-- Called by the accounts module with the secret key (rpc). Returns one word:
--   'deactivated'          done
--   'already_deactivated'  nothing to change; sessions are deleted again anyway
--   'own_account'          an Admin may not deactivate themselves
--   'not_admin'            the actor is no longer an active Admin
--   'not_found'            no profile with that id

create function public.deactivate_account(p_user_id uuid, p_actor_id uuid)
returns text
language plpgsql
-- security definer: runs as the migration's owner, because service_role has
-- no rights on Supabase's auth schema. search_path is empty, so every name
-- below is written in full and nobody can slip in a table of the same name.
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_user_id = p_actor_id then
    return 'own_account';
  end if;

  -- Lock the actor's and the target's rows, always in the same order (by id).
  -- Two Admins deactivating each other at the same moment then run one after
  -- the other: the second finds it is no longer an active Admin and stops.
  -- The fixed order means they can never wait for each other (deadlock).
  -- Together with 'own_account', this is what keeps at least one active Admin:
  -- the actor is always an active Admin other than the target.
  perform 1
     from public.profiles
    where user_id in (p_user_id, p_actor_id)
    order by user_id
      for update;

  if not exists (
    select 1
      from public.profiles
     where user_id = p_actor_id
       and role = 'admin'
       and status = 'active'
  ) then
    return 'not_admin';
  end if;

  select status into v_status from public.profiles where user_id = p_user_id;
  if not found then
    return 'not_found';
  end if;

  if v_status = 'active' then
    update public.profiles set status = 'deactivated' where user_id = p_user_id;
  end if;

  -- Also when already deactivated: someone who signed in straight to Supabase
  -- since then (the anon key allows it) loses that session too.
  delete from auth.sessions where user_id = p_user_id;

  return case when v_status = 'active' then 'deactivated' else 'already_deactivated' end;
end;
$$;

comment on function public.deactivate_account(uuid, uuid) is
  'One transaction: set the profile to deactivated and delete the person''s auth sessions. '
  'Refuses the actor''s own account and an actor who is not an active Admin. '
  'Called by the accounts module with rpc() (#106).';

revoke execute on function public.deactivate_account(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.deactivate_account(uuid, uuid)
  to service_role;
