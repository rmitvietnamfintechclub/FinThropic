-- 08_documents_bucket.test.sql
-- PBI-021.1 (#128), step 1: the documents bucket is private, caps a file at
-- 20 MiB, leaves the type check to the app (no MIME list), and no policy on
-- storage.objects reaches it, so no user token can touch its objects. The only
-- policy there is for the avatars bucket (#365, 15_avatars_bucket.test.sql).
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

select ok(exists (select 1 from storage.buckets where id = 'documents'),
  'the documents bucket exists');

select is((select public from storage.buckets where id = 'documents'), false,
  'the documents bucket is private');

select is((select file_size_limit from storage.buckets where id = 'documents'),
  20::bigint * 1024 * 1024,
  'a file is at most 20 MiB, like MAX_FILE_BYTES');

select ok((select allowed_mime_types is null from storage.buckets where id = 'documents'),
  'no MIME list: the app checks the type by the file name');

select is_empty(
  $$ select policyname from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname <> 'avatars_own_picture' $$,
  'storage.objects has no other policy, so no user token reaches the documents bucket');

select * from finish();
rollback;
