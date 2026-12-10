-- 08_documents_bucket.test.sql
-- PBI-021.1 (#128), step 1: the documents bucket is private, takes only the
-- four file types the worker reads, caps a file at 20 MiB, and no policy lets
-- a user token touch its objects. Runs in a transaction that is rolled back.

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

select set_eq(
  $$ select unnest(allowed_mime_types) from storage.buckets where id = 'documents' $$,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv'
  ],
  'only PDF, DOCX, XLSX and CSV are accepted');

select is_empty(
  $$ select policyname from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and (coalesce(qual, '') || coalesce(with_check, '')) like '%documents%' $$,
  'no policy on storage.objects opens the documents bucket to a user token');

select * from finish();
rollback;
