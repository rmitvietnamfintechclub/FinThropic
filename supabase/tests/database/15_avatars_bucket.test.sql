-- 15_avatars_bucket.test.sql
-- PBI-048.4 (#365): the avatars bucket and its one policy.
-- Rule: an active person reads, adds, replaces and removes the object named
-- their own user id, and nothing else. An Admin gets no extra access. A visitor
-- and a deactivated account get nothing.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

-- The bucket -------------------------------------------------------------------
select is((select public from storage.buckets where id = 'avatars'), false,
  'the avatars bucket exists and is private');
select is((select file_size_limit from storage.buckets where id = 'avatars'), 150000::bigint,
  'a picture is at most 150,000 bytes');
select is((select allowed_mime_types from storage.buckets where id = 'avatars'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'only JPEG, PNG and WebP: never SVG, which can carry script');

-- Four people; two have a picture, inserted as the database owner --------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'Other',       'other@example.test',  'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'Deactivated', 'gone@example.test',   'member', 'deactivated');

insert into storage.objects (bucket_id, name) values
  ('avatars',   '00000000-0000-0000-0000-0000000000a2'),
  ('avatars',   '00000000-0000-0000-0000-0000000000a4'),
  -- The member's id as a name in the other bucket: the policy must not open it.
  ('documents', '00000000-0000-0000-0000-0000000000a1');

-- Storage blocks a plain SQL delete unless this is set, as its own API does. Set
-- here, so that a refused delete below is the policy's doing.
set local storage.allow_delete_query = 'true';


-- Visitor: no session ----------------------------------------------------------
set local role anon;
select is_empty($$select * from storage.objects$$, 'a visitor sees no picture');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'a visitor cannot add a picture');
select lives_ok($$update storage.objects set metadata = '{"by": "visitor"}'$$,
  'a visitor''s blind update runs; the check at the end shows it changed nothing');
select lives_ok($$delete from storage.objects$$,
  'a visitor''s blind delete runs; the check at the end shows it removed nothing');
reset role;


-- Member -----------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated"}', true);

select is_empty($$select * from storage.objects$$,
  'a member without a picture sees no object: no other person''s picture, no club file');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1')$$,
  'a member adds their own picture');
select results_eq($$select bucket_id, name from storage.objects$$,
  $$values ('avatars'::text, '00000000-0000-0000-0000-0000000000a1'::text)$$,
  'a member sees exactly their own picture');
select results_eq(
  $$update storage.objects set metadata = '{"by": "owner"}'
    where name = '00000000-0000-0000-0000-0000000000a1' returning bucket_id$$,
  $$values ('avatars'::text)$$, 'a member replaces their own picture');

select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a3')$$,
  '42501', null, 'a member cannot add a picture for someone else');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1/second')$$,
  '42501', null, 'a member cannot add a second file under their own id');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', 'anything.png')$$,
  '42501', null, 'a member cannot add a file with another name');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('documents', 'anything.pdf')$$,
  '42501', null, 'a member cannot add a file to the documents bucket');
select throws_ok(
  $$update storage.objects set bucket_id = 'documents', name = 'anything.pdf'
    where name = '00000000-0000-0000-0000-0000000000a1'$$,
  '42501', null, 'a member cannot move their picture into the documents bucket');
select throws_ok(
  $$update storage.objects set name = '00000000-0000-0000-0000-0000000000a3'
    where name = '00000000-0000-0000-0000-0000000000a1'$$,
  '42501', null, 'a member cannot turn their picture into someone else''s');
select is_empty(
  $$update storage.objects set metadata = '{"by": "member"}'
    where name = '00000000-0000-0000-0000-0000000000a2' returning id$$,
  'a member cannot replace someone else''s picture');
select is_empty(
  $$delete from storage.objects where name = '00000000-0000-0000-0000-0000000000a2' returning id$$,
  'a member cannot remove someone else''s picture');


-- Admin: no extra access -------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a3", "role": "authenticated"}', true);
select is_empty($$select * from storage.objects$$, 'an Admin sees no member''s picture');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'an Admin cannot add a picture for a member');
select lives_ok($$update storage.objects set metadata = '{"by": "admin"}'$$,
  'an Admin''s blind update runs; the check at the end shows it changed nothing');
select lives_ok($$delete from storage.objects$$,
  'an Admin''s blind delete runs; the check at the end shows it removed nothing');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a3')$$,
  'an Admin adds their own picture');
select results_eq(
  $$delete from storage.objects where bucket_id = 'avatars' returning name$$,
  $$values ('00000000-0000-0000-0000-0000000000a3'::text)$$,
  'an Admin removes their own picture, and only that one');


-- Deactivated account: has a picture, and a token that has not expired yet -------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a4", "role": "authenticated"}', true);
select is_empty($$select * from storage.objects$$,
  'a deactivated account sees no picture, not even its own');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a4')$$,
  '42501', null, 'a deactivated account cannot add a picture');
select lives_ok($$update storage.objects set metadata = '{"by": "gone"}'$$,
  'a deactivated account''s blind update runs; the check at the end shows it changed nothing');
select lives_ok($$delete from storage.objects$$,
  'a deactivated account''s blind delete runs; the check at the end shows it removed nothing');
reset role;


-- What is left -----------------------------------------------------------------
select results_eq(
  $$select bucket_id, name, metadata->>'by' from storage.objects
    where name like '00000000-0000-0000-0000-0000000000a_' order by name, bucket_id$$,
  $$values ('avatars'::text,   '00000000-0000-0000-0000-0000000000a1'::text, 'owner'::text),
           ('documents'::text, '00000000-0000-0000-0000-0000000000a1'::text, null),
           ('avatars'::text,   '00000000-0000-0000-0000-0000000000a2'::text, null),
           ('avatars'::text,   '00000000-0000-0000-0000-0000000000a4'::text, null)$$,
  'only the owners'' own changes went through');

select * from finish();

rollback;
