-- 05_member_cannot_read_ebmb.test.sql
-- PBI-017.2 (#111) AC1 pgTAP twin: when only an EBMB document matches a question,
-- an authenticated Member gets zero rows from chunks, documents, vector search,
-- and keyword search, even with spoofed role claims in the JWT.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

-- Three people and one EBMB-only document, inserted as the database owner
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'member@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ebmb@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'admin@example.test');

insert into public.profiles (user_id, name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'Member',      'member@example.test', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'EBMB member', 'ebmb@example.test',   'ebmb',   'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'Admin',       'admin@example.test',  'admin',  'active');

insert into public.documents (id, name, file_type, storage_path, access_level, owner, status) values
  ('00000000-0000-0000-0000-0000000000d2', 'EBMB Executive Reserve Charter', 'pdf',
   'docs/ebmb-charter.pdf', 'ebmb', '00000000-0000-0000-0000-0000000000a3', 'ready');

insert into public.chunks (id, document_id, chunk_index, page, text, embedding, embedding_model, pipeline_version) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000d2', 0, 47,
   'Executive stipend approval code ZQ-841 requires unanimous board sign-off.',
   (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 'test-model', 'test');

set local role authenticated;

-- Member session: sees zero rows everywhere for EBMB-only content (6 assertions)
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a1"}', true);

select is(public.current_user_level(), 'member',
  'an active member resolves to member level');
select is_empty($$select * from public.chunks$$,
  'AC1: a member sees 0 rows when only an EBMB chunk exists');
select is_empty($$select * from public.chunks where id = '00000000-0000-0000-0000-00000000c001'$$,
  'a member cannot read the EBMB chunk even by its chunk id');
select is_empty($$select * from public.documents$$,
  'a member sees 0 documents when only an EBMB document exists');
select is_empty(
  $$select * from public.search_chunks_vector(
      (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)$$,
  'vector search returns 0 rows for a member when only an EBMB chunk matches');
select is_empty($$select * from public.search_chunks_keyword('ZQ-841', 5)$$,
  'keyword search returns 0 rows for a member when only an EBMB chunk matches');

-- Member with spoofed role claims in the JWT still reads at member level (4 assertions)
select set_config(
  'request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "ebmb", "app_metadata": {"role": "ebmb"}}',
  true
);

select is(public.current_user_level(), 'member',
  'spoofed role claims in the JWT do not elevate a member level');
select is_empty($$select * from public.chunks$$,
  'a member with spoofed JWT role claims still sees 0 EBMB chunks');
select is_empty(
  $$select * from public.search_chunks_vector(
      (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5)$$,
  'vector search ignores spoofed JWT role claims for a member');
select is_empty($$select * from public.search_chunks_keyword('ZQ-841', 5)$$,
  'keyword search ignores spoofed JWT role claims for a member');

-- Positive control: an EBMB member reads and retrieves the EBMB-only chunk (3 assertions)
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a2"}', true);

select is((select count(*)::int from public.chunks), 1,
  'an EBMB member reads the seeded EBMB chunk');
select is(
  (select chunk_id from public.search_chunks_vector(
     (array[1, 0]::real[] || array_fill(0::real, array[766]))::vector, 5) limit 1),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'vector search returns the EBMB chunk for an EBMB member');
select is(
  (select chunk_id from public.search_chunks_keyword('ZQ-841', 5) limit 1),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'keyword search returns the EBMB chunk for an EBMB member');

reset role;

select * from finish();

rollback;
