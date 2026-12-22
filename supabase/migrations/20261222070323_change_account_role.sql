-- 20261222070323_change_account_role.sql
-- PBI-060.7 (#496): an Admin changes the role of an account.
--
-- The new role counts from the person's next request: the server and Row Level
-- Security both read it from profiles each time, so no session has to end.
--
-- Called by the accounts module with the secret key (rpc), behind
-- withRole(["admin"]). Returns one word:
--   'changed'      done, also when the account already had that role
--   'own_account'  an Admin may not change their own role
--   'not_admin'    the actor is no longer an active Admin
--   'not_found'    no profile with that id
create function public.change_account_role(
  p_user_id  uuid,
  p_role     text,
  p_actor_id uuid
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_user_id = p_actor_id then
    return 'own_account';
  end if;

  -- The same two rows in the same order as deactivate_account (20261208095705), so
  -- two Admins acting on each other run one after the other and never wait for each
  -- other. The actor stays an active Admin, so at least one is always left.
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

  update public.profiles set role = p_role where user_id = p_user_id;
  if not found then
    return 'not_found';
  end if;
  return 'changed';
end;
$$;

revoke execute on function public.change_account_role(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.change_account_role(uuid, text, uuid)
  to service_role;
