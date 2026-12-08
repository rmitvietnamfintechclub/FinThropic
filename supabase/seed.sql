-- Local seed data, run by `supabase db reset` after the migrations.
-- Synthetic data only: never real emails, names or club documents.


-- Two intern accounts at Member level (PBI-014.2, #104) ---------------------
-- Members read ready member documents only (0005_read_by_level.sql). Consent is
-- still pending, so the consent screen is part of the test. The password is for
-- local databases only; the test project is set up as in docs/OPERATIONS.md.
-- No documents here: the pgTAP tests 02, 03 and 05 expect a member to see only
-- their own rows, so a seeded ready document fails them.
-- Supabase Auth needs the token columns as empty strings, not null, and an
-- email identity row for sign-in with email and password.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', interns.id, 'authenticated', 'authenticated', interns.email,
  extensions.crypt('intern-local-only', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', ''
from (values
  ('10000000-0000-4000-8000-000000000001'::uuid, 'intern1@example.test'),
  ('10000000-0000-4000-8000-000000000002'::uuid, 'intern2@example.test')
) as interns (id, email);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  users.id::text, users.id,
  jsonb_build_object('sub', users.id::text, 'email', users.email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users as users
where users.email in ('intern1@example.test', 'intern2@example.test');

insert into public.profiles (user_id, name, email, role, status, semester) values
  ('10000000-0000-4000-8000-000000000001', 'Test Intern 1', 'intern1@example.test', 'member', 'active', '2026C'),
  ('10000000-0000-4000-8000-000000000002', 'Test Intern 2', 'intern2@example.test', 'member', 'active', '2026C');
