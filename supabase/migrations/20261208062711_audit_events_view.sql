-- 20261208062711_audit_events_view.sql
-- PBI-022.3 (#134): the audit log as GET /api/audit shows it, with who acted.
--
-- audit_logs has no role column and, on purpose, no foreign key to the
-- account (0002: the log outlives it), so the API cannot join profiles by
-- itself. The screen filters by the actor's role and name, and pages the
-- result, so the join has to happen before the filter, in the database:
--   actor_name, actor_role  the actor's profile now; null for the system
--                           (no actor) or when the profile is gone
--   target_email            for an account event (action 'account.*'), the
--                           email of the account it was done to; the event
--                           stores that account's user id as its target
--
-- Access: security invoker, so the view reads audit_logs and profiles with
-- the caller's own rights and Row Level Security still applies. audit_logs
-- has no select policy, so a signed-in person's token sees no row through the
-- view either. Only the audit module reads it, with the secret key, behind
-- withRole(["admin"]) (ADR 0005).
create view public.audit_events
with (security_invoker = true)
as
select
  l.id,
  l.actor,
  l.action,
  l.target,
  l.metadata,
  l.time,
  actor_profile.name  as actor_name,
  actor_profile.role  as actor_role,
  target_profile.email as target_email
from public.audit_logs l
left join public.profiles actor_profile
  on actor_profile.user_id = l.actor
left join public.profiles target_profile
  on l.action like 'account.%'
 and target_profile.user_id::text = l.target;

-- Supabase grants every new view to anon and authenticated. Nobody reads the
-- log with a user token, so take that away; the secret key keeps its access.
revoke all on public.audit_events from public, anon, authenticated;
grant select on public.audit_events to service_role;
