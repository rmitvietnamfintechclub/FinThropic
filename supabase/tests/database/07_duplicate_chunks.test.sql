-- 07_duplicate_chunks.test.sql
-- PBI-008.5 (#149, ADR 0034): the same passage in two files is returned once by both
-- searches; the copy kept is one the reader may open; rows without a hash are never
-- merged; the SQL hash matches the worker's Python hash; the worker's write stores it.
-- Vectors are 768 numbers: a value in the first two places, zeros after.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

-- The SQL hash is the worker's hash ---------------------------------------------
-- The expected value is ingest/steps/dedupe.py text_hash('  Quy  định\n ngân sách\t').
select is(
  public.chunk_text_hash(E'  Quy  định\n ngân sách\t'),
  '543cdf5c341288d986bd6b9a077385a3c9af147e89356fe84548ec9060261bd4',
  'chunk_text_hash() gives the same hash as the worker (spacing and trimming)');
select is(
  public.chunk_text_hash(normalize(E'Quy định ngân sách', NFD)),
  '543cdf5c341288d986bd6b9a077385a3c9af147e89356fe84548ec9060261bd4',
  'chunk_text_hash() reads decomposed Vietnamese letters as the composed ones');

-- People and documents, inserted as the database owner -----------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d1', 'Rules 2026',      'pdf',  'docs/rules.pdf',   'member',
   '00000000-0000-0000-0000-0000000000a2', 'ready'),
  ('00000000-0000-0000-0000-0000000000d2', 'Rules 2026 copy', 'docx', 'docs/rules.docx',  'member',
   '00000000-0000-0000-0000-0000000000a2', 'ready'),
  ('00000000-0000-0000-0000-0000000000d3', 'Board pack',      'pdf',  'docs/board.pdf',   'ebmb',
   '00000000-0000-0000-0000-0000000000a2', 'ready');

-- The question vector is [1, 0, 0, ...].
-- c001 (member file 1) and c002 (member file 2) hold the same passage; c001 is nearer.
-- c004 (EBMB) holds it too and is the nearest of all: a Member must still get c001.
-- c003 is a different passage. c005 and c006 have the same text but no hash (stored
-- before hashes existed): they must not be merged.
insert into public.chunks (id, document_id, chunk_index, page, text, text_hash, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d1', 0, 1,
   'The Treasurer signs every budget request.', public.chunk_text_hash('The Treasurer signs every budget request.'),
   (array[0.99, 0.14]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000d2', 0, null,
   'The Treasurer signs every budget request.', public.chunk_text_hash('The Treasurer signs every budget request.'),
   (array[0.9, 0.44]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-0000000000d1', 1, 2,
   'The club logo is blue and white.', public.chunk_text_hash('The club logo is blue and white.'),
   (array[0, 1]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-0000000000d3', 0, 1,
   'The Treasurer signs every budget request.', public.chunk_text_hash('The Treasurer signs every budget request.'),
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-0000000000d1', 2, 3,
   'An old chunk with no hash.', null,
   (array[0.5, 0.86]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test'),
  ('00000000-0000-0000-0000-00000000c006', '00000000-0000-0000-0000-0000000000d2', 1, null,
   'An old chunk with no hash.', null,
   (array[0.5, 0.86]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test');


-- As a member ------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);

select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10)
   where chunk_text = 'The Treasurer signs every budget request.'),
  1, 'vector search returns a passage held by two files once');
select is(
  (select chunk_id from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10) limit 1),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'the copy kept is the nearest one the member may read, not the nearer EBMB copy');
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10)),
  4, 'the member gets the passage once, the other passage, and both chunks without a hash');
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10)
   where chunk_text = 'An old chunk with no hash.'),
  2, 'rows without a hash are never merged');
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 2)),
  2, 'match_count still counts distinct passages: a duplicate does not take a slot');

select is(
  (select count(*)::int from public.search_chunks_keyword('Treasurer budget', 10)),
  1, 'keyword search returns a passage held by two files once');
select ok(
  (select document_id from public.search_chunks_keyword('Treasurer budget', 10) limit 1)
    in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2'),
  'the keyword copy kept is a member copy');


-- As an EBMB member --------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a2"}', true);
select is(
  (select chunk_id from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10) limit 1),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'an EBMB member gets the copy with the lowest id, although the EBMB copy is nearest');
select is(
  (select 1 - similarity from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10) limit 1)::numeric(6, 4),
  0::numeric(6, 4),
  'the passage keeps the nearest copy''s score (the EBMB copy, distance 0)');
-- Both searches must return the same chunk for a passage, or RRF (mergeRrf, which adds
-- scores by chunkId) would keep two copies of it.
select is(
  (select chunk_id from public.search_chunks_keyword('Treasurer budget', 10) limit 1),
  (select chunk_id from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10) limit 1),
  'vector and keyword search return the same copy of a passage');
select is(
  (select count(*)::int from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 10)
   where chunk_text = 'The Treasurer signs every budget request.'),
  1, 'three copies, one result');
reset role;


-- The worker's write stores the hash ------------------------------------------------
select public.replace_document_chunks(
  '00000000-0000-0000-0000-0000000000d2'::uuid, 'ready', null, '[]'::jsonb,
  jsonb_build_array(jsonb_build_object(
    'chunk_index', 0, 'text', 'New text.', 'text_hash', 'abc123',
    'embedding', (select jsonb_agg(0.1) from generate_series(1, 768)),
    'embedding_model', 'test-model', 'pipeline_version', 'test')));
select is(
  (select text_hash from public.chunks where document_id = '00000000-0000-0000-0000-0000000000d2'),
  'abc123', 'replace_document_chunks stores text_hash');

select * from finish();

rollback;
