-- 07_audit_events.test.sql
-- PBI-022.3 (#134): the view public.audit_events, which GET /api/audit reads.
-- It adds the actor's name and role, and an account event's target email, with
-- exactly one row per event; and nobody reads it with a user token, not even
-- an Admin's. Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

-- Two people and four events, inserted as the database owner -------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member@example.test');

insert into public.profiles (user_id, name, email, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Test Admin',  'admin@example.test',  'admin'),
  ('00000000-0000-0000-0000-0000000000a2', 'Test Member', 'member@example.test', 'member');

insert into public.audit_logs (id, actor, action, target, metadata) values
  -- An Admin creates the member's account: the target is the account's user id.
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1',
   'account.create', '00000000-0000-0000-0000-0000000000a2', '{"role": "member"}'),
  -- The system (no actor) uploads a batch.
  ('00000000-0000-0000-0000-0000000000e2', null,
   'document.upload', '2 files', '{"files": ["a.pdf", "b.pdf"]}'),
  -- Someone whose profile is gone deletes a document.
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c9',
   'document.delete', 'old.pdf', '{}'),
  -- A document event whose target happens to read like the member's user id.
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000a1',
   'document.reclassify', '00000000-0000-0000-0000-0000000000a2', '{}');


-- Shape and access ---------------------------------------------------------------
select has_view('public', 'audit_events', 'the view audit_events exists');

select ok(
  (select 'security_invoker=true' = any(reloptions) from pg_class
   where oid = 'public.audit_events'::regclass),
  'audit_events is security invoker, so Row Level Security on audit_logs still applies');

select ok(not has_table_privilege('anon', 'public.audit_events', 'select'),
  'a visitor has no select on audit_events');
select ok(not has_table_privilege('authenticated', 'public.audit_events', 'select'),
  'a signed-in person has no select on audit_events');
select ok(has_table_privilege('service_role', 'public.audit_events', 'select'),
  'the secret key (the audit module) can read audit_events');


-- What the view adds -----------------------------------------------------------
select is((select count(*) from public.audit_events), (select count(*) from public.audit_logs),
  'one row per event: the joins never repeat or drop one');

select results_eq(
  $$select actor_name, actor_role, target_email from public.audit_events
    where id = '00000000-0000-0000-0000-0000000000e1'$$,
  $$values ('Test Admin'::text, 'admin'::text, 'member@example.test'::text)$$,
  'an account event shows who acted, their role, and the email of the account it was done to');

select results_eq(
  $$select actor, actor_name, actor_role from public.audit_events
    where id = '00000000-0000-0000-0000-0000000000e2'$$,
  $$values (null::uuid, null::text, null::text)$$,
  'a system event has no actor, name or role');

select results_eq(
  $$select actor_name, actor_role from public.audit_events
    where id = '00000000-0000-0000-0000-0000000000e3'$$,
  $$values (null::text, null::text)$$,
  'an actor whose profile is gone keeps the event, with no name or role');

select is(
  (select target_email from public.audit_events where id = '00000000-0000-0000-0000-0000000000e4'),
  null,
  'a document event never shows an account''s email, even if its target reads like a user id');

select results_eq(
  $$select target, metadata from public.audit_events
    where id = '00000000-0000-0000-0000-0000000000e2'$$,
  $$values ('2 files'::text, '{"files": ["a.pdf", "b.pdf"]}'::jsonb)$$,
  'the target and metadata are passed through as stored');


-- Safety net: a grant added by mistake still shows nothing -----------------------
-- If someone later grants select to authenticated, security invoker means the
-- Admin's own token still meets audit_logs' Row Level Security (no policy).
grant select on public.audit_events to authenticated;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select is_empty($$select * from public.audit_events$$,
  'even with a select grant, an Admin''s own token reads no event through the view');
reset role;

select * from finish();

rollback;
