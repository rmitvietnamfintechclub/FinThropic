-- 06_processing_lock.test.sql
-- PBI-008.7 (#300): acquire_processing_lock records processing_started_at, rejects
-- active locks, atomically reclaims stale or legacy null-timestamp locks, and
-- replace_document_chunks clears processing_started_at on release.
-- Runs inside a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

-- Test data -------------------------------------------------------------------
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000000a2', 'lock-test@example.test');

insert into public.profiles (user_id, name, email)
values ('00000000-0000-0000-0000-0000000000a2', 'Lock Test', 'lock-test@example.test');

insert into public.documents (id, name, file_type, storage_path, owner, status)
values ('00000000-0000-0000-0000-0000000000d2', 'stale.pdf', 'pdf',
        'docs/stale.pdf', '00000000-0000-0000-0000-0000000000a2', 'uploading');

select has_column(
  'public', 'documents', 'processing_started_at',
  'documents.processing_started_at column exists');

-- 1. Fresh lock on an uploading document --------------------------------------
select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (true, false, null::integer)$$,
  'fresh document acquires lock without reclamation');

select ok(
  (select status = 'processing' and processing_started_at is not null
     from public.documents
    where id = '00000000-0000-0000-0000-0000000000d2'),
  'acquire_processing_lock sets status=processing and processing_started_at');

-- 2. Active lock (just taken, or 29 min old) is skipped -----------------------
select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (false, false, null::integer)$$,
  'immediate second acquire is rejected while lock is active');

update public.documents
   set processing_started_at = now() - interval '29 minutes'
 where id = '00000000-0000-0000-0000-0000000000d2';

select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (false, false, null::integer)$$,
  'lock younger than 30 min (29 min) is still skipped');

-- 3. Stale lock (35 min old) is atomically reclaimed --------------------------
update public.documents
   set processing_started_at = now() - interval '35 minutes'
 where id = '00000000-0000-0000-0000-0000000000d2';

select results_eq(
  $$select acquired, reclaimed
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (true, true)$$,
  'lock older than 30 min (35 min) is reclaimed');

-- Re-test exact age calculation cleanly on a 35-minute stale lock.
update public.documents
   set processing_started_at = now() - interval '35 minutes'
 where id = '00000000-0000-0000-0000-0000000000d2';

select is(
  (select previous_lock_age_seconds
     from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)),
  2100,
  'reclaiming a 35-minute lock reports previous_lock_age_seconds = 2100');

select ok(
  (select processing_started_at > now() - interval '1 minute'
     from public.documents
    where id = '00000000-0000-0000-0000-0000000000d2'),
  'reclaiming refreshes processing_started_at to now()');

select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (false, false, null::integer)$$,
  'second caller immediately after reclamation cannot take the lock');

-- 4. Legacy processing row with null processing_started_at self-heals ---------
update public.documents
   set status = 'processing', processing_started_at = null
 where id = '00000000-0000-0000-0000-0000000000d2';

select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 1800)$$,
  $$values (true, true, null::integer)$$,
  'legacy processing row with null processing_started_at is reclaimed with null age');

-- 5. replace_document_chunks clears processing_started_at ---------------------
select public.replace_document_chunks(
  '00000000-0000-0000-0000-0000000000d2'::uuid,
  'ready',
  null,
  '[]'::jsonb,
  jsonb_build_array(
    jsonb_build_object(
      'chunk_index', 0,
      'page', 1,
      'text', 'recovered chunk',
      'embedding', (select jsonb_agg(0) from generate_series(1, 768)),
      'embedding_model', 'test-model',
      'pipeline_version', 'v3'
    )
  ),
  'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'
);

select ok(
  (select status = 'ready' and processing_started_at is null
     from public.documents
    where id = '00000000-0000-0000-0000-0000000000d2'),
  'replace_document_chunks clears processing_started_at when setting ready');

-- 6. Missing document & invalid timeout ---------------------------------------
select results_eq(
  $$select acquired, reclaimed, previous_lock_age_seconds
    from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000ff'::uuid, 1800)$$,
  $$values (false, false, null::integer)$$,
  'unknown document id returns acquired=false');

select throws_ok(
  $$select * from public.acquire_processing_lock('00000000-0000-0000-0000-0000000000d2'::uuid, 0)$$,
  '22023',
  null,
  'non-positive p_stale_after_seconds is rejected');

-- 7. Permissions: service_role only -------------------------------------------
select is(
  has_function_privilege(
    'anon', 'public.acquire_processing_lock(uuid,integer)', 'execute'),
  false,
  'anon cannot execute acquire_processing_lock');

select is(
  has_function_privilege(
    'authenticated', 'public.acquire_processing_lock(uuid,integer)', 'execute'),
  false,
  'authenticated cannot execute acquire_processing_lock');

select is(
  has_function_privilege(
    'service_role', 'public.acquire_processing_lock(uuid,integer)', 'execute'),
  true,
  'service_role can execute acquire_processing_lock');

select * from finish();

rollback;
