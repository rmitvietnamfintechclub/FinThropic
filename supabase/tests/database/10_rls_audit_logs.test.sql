-- 10_rls_audit_logs.test.sql
-- PBI-018.3 (#115): Row Level Security on public.audit_logs, case by case.
-- Rule today: no policy, so no user token reads or writes the log, whatever the
-- role. Events are written on the server through the audit module, and the
-- Admin audit screen reads them on the server (PBI-022.3). Above all, nobody can
-- add, rewrite or erase an event through a user token, or the log proves
-- nothing. A read policy added later must change this file in the same PR.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

-- Four people and three events, inserted as the database owner -----------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'admin',  'deactivated');

insert into public.audit_logs (id, actor, action, target) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a3', 'account.create',
   '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a3', 'document.delete',
   'docs/minutes.pdf'),
  ('00000000-0000-0000-0000-0000000000f3', null, 'document.index', 'docs/handbook.pdf');


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select lives_ok($$update public.audit_logs set action = 'rewritten'$$,
  'a visitor''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.audit_logs$$,
  'a visitor''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.audit_logs$$, 'a visitor sees no audit event');
select throws_ok(
  $$insert into public.audit_logs (action, target) values ('account.create', 'x')$$,
  '42501', null, 'a visitor cannot add an audit event');
select is_empty($$update public.audit_logs set action = 'nothing' returning id$$,
  'a visitor cannot rewrite an audit event');
select is_empty($$delete from public.audit_logs returning id$$,
  'a visitor cannot erase an audit event');

reset role;


-- Member and EBMB member ---------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);
select lives_ok($$update public.audit_logs set action = 'rewritten'$$,
  'the member account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.audit_logs$$,
  'the member account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.audit_logs$$,
  'a member cannot read the audit log, not even events about themselves');
select throws_ok(
  $$insert into public.audit_logs (actor, action, target)
    values ('00000000-0000-0000-0000-0000000000a3', 'account.role_change', '00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a member cannot add an event in an admin''s name');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a2", "role": "authenticated"}', true);
select lives_ok($$update public.audit_logs set action = 'rewritten'$$,
  'the ebmb account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.audit_logs$$,
  'the ebmb account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.audit_logs$$, 'an EBMB member cannot read the audit log');
select is_empty($$delete from public.audit_logs returning id$$,
  'an EBMB member cannot erase an audit event');


-- Admin: reads the log on the server, never through their token ---------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select lives_ok($$update public.audit_logs set action = 'rewritten'$$,
  'the admin account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.audit_logs$$,
  'the admin account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.audit_logs$$,
  'an admin token cannot read the log directly: GET /api/audit reads it on the server');
select throws_ok(
  $$insert into public.audit_logs (actor, action, target)
    values ('00000000-0000-0000-0000-0000000000a3', 'document.delete', 'x')$$,
  '42501', null, 'an admin token cannot add an audit event');
select is_empty(
  $$update public.audit_logs set actor = null
    where id = '00000000-0000-0000-0000-0000000000f2' returning id$$,
  'an admin token cannot hide who acted');
select is_empty(
  $$delete from public.audit_logs where actor = '00000000-0000-0000-0000-0000000000a3' returning id$$,
  'an admin token cannot erase their own events');


-- Deactivated admin ----------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select lives_ok($$update public.audit_logs set action = 'rewritten'$$,
  'the gone account''s blind update (no where, no returning) runs; the owner''s check at the end shows it changed nothing');
select lives_ok($$delete from public.audit_logs$$,
  'the gone account''s blind delete (no where, no returning) runs; the owner''s check at the end shows it removed nothing');

select is_empty($$select * from public.audit_logs$$, 'a deactivated admin cannot read the audit log');

reset role;


-- Nothing above changed the log ------------------------------------------------
select results_eq(
  $$select id, actor, action, target from public.audit_logs
    where id::text like '00000000-0000-0000-0000-0000000000f_' order by id$$,
  $$values ('00000000-0000-0000-0000-0000000000f1'::uuid, '00000000-0000-0000-0000-0000000000a3'::uuid,
            'account.create'::text, '00000000-0000-0000-0000-0000000000a1'::text),
           ('00000000-0000-0000-0000-0000000000f2'::uuid, '00000000-0000-0000-0000-0000000000a3'::uuid,
            'document.delete'::text, 'docs/minutes.pdf'::text),
           ('00000000-0000-0000-0000-0000000000f3'::uuid, null::uuid,
            'document.index'::text, 'docs/handbook.pdf'::text)$$,
  'no audit event was changed or removed through a user token');
select is((select count(*)::int from public.audit_logs where target = 'x'), 0,
  'no audit event was added through a user token');

select * from finish();

rollback;
