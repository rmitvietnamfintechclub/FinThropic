-- 18_answer_telemetry.test.sql
-- ADR 0046: numbers about each answer. Free text cannot be stored, no signed-in
-- token reads or writes them, and they are deleted after 6 months.
-- Runs in a transaction that is rolled back.

begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

create function pg_temp.row_with(p_change jsonb default '{}') returns jsonb language sql as $$
  select '{"request_id":"req-1","pipeline_version":"bilingual@a172fba","prompt_version":"answer-v4",
    "outcome":"answered","retrieved_count":2,"candidate_count":1,"used_count":1,"citation_count":1,
    "top_score":0.7,"total_ms":900,
    "candidate_chunk_ids":["00000000-0000-0000-0000-0000000000c1"],
    "candidate_document_ids":["00000000-0000-0000-0000-0000000000d1"],"candidate_scores":[0.7],
    "used_chunk_ids":["00000000-0000-0000-0000-0000000000c1"],
    "used_document_ids":["00000000-0000-0000-0000-0000000000d1"],"used_scores":[0.7]}'::jsonb || p_change
$$;
create function pg_temp.call_with(p_change jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_array('{"operation":"answer","model":"openai-compatible:gpt-6-luna","status":"ok",
    "duration_ms":700,"input_tokens":100,"output_tokens":20,"cost_usd":0.0000225}'::jsonb || p_change)
$$;
grant execute on all functions in schema pg_temp to public;


-- Who may use it ---------------------------------------------------------------------
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.answer_telemetry'::regclass),
  'row level security is on and forced on answer_telemetry');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.answer_telemetry_calls'::regclass),
  'row level security is on and forced on answer_telemetry_calls');
select ok(not has_table_privilege(r, t, p), r || ' has no ' || p || ' on ' || t)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.answer_telemetry', 'public.answer_telemetry_calls']) t,
       unnest(array['select', 'insert']) p;
select ok(not has_function_privilege(r, 'public.save_answer_telemetry(jsonb, jsonb)', 'execute'),
  r || ' cannot save telemetry') from unnest(array['anon', 'authenticated']) r;
select ok(not has_function_privilege('service_role', 'public.delete_expired_answer_telemetry()', 'execute'),
  'the secret key cannot run the clean-up');


-- Saving -----------------------------------------------------------------------------
set local role service_role;

select lives_ok($$select public.save_answer_telemetry(pg_temp.row_with(), pg_temp.call_with())$$,
  'the secret key saves a row and its calls');
select lives_ok($$select public.save_answer_telemetry(
    pg_temp.row_with('{"request_id":"req-2","question":"SECRET","id":"00000000-0000-0000-0000-0000000000aa","created_at":"2000-01-01"}'),
    pg_temp.call_with('{"prompt":"SECRET"}'))$$,
  'a key that is not a column is dropped');

reset role;

select ok(not exists (
    select 1 from public.answer_telemetry t left join public.answer_telemetry_calls c on c.telemetry_id = t.id
     where to_jsonb(t)::text || to_jsonb(c)::text like '%SECRET%'),
  'the dropped text is not stored anywhere');
select results_eq(
  $$select id = '00000000-0000-0000-0000-0000000000aa', created_at = now() from public.answer_telemetry where request_id = 'req-2'$$,
  $$values (false, true)$$, 'the caller cannot choose the id or the time');
select is((select count(*)::int from public.answer_telemetry_calls), 2, 'each row has its call');


-- Free text is refused ----------------------------------------------------------------
select throws_ok($$select public.save_answer_telemetry(pg_temp.row_with('{"request_id":"what is the fee?"}'), '[]')$$,
  '23514', null, 'a question is not a request id');
select throws_ok($$select public.save_answer_telemetry(pg_temp.row_with('{"failed_step":"no such file"}'), '[]')$$,
  '23514', null, 'an error message is not a step');
select throws_ok($$select public.save_answer_telemetry(pg_temp.row_with('{"error_kind":"bad key"}'), '[]')$$,
  '23514', null, 'an error message is not a kind');
select throws_ok($$select public.save_answer_telemetry(pg_temp.row_with(), pg_temp.call_with('{"model":"some text"}'))$$,
  '23514', null, 'text is not a model');
select throws_ok($$select public.save_answer_telemetry(pg_temp.row_with('{"used_chunk_ids":["a passage"]}'), '[]')$$,
  '22P02', null, 'text is not a passage id');
select is((select count(*)::int from public.answer_telemetry), 2, 'a refused save leaves nothing behind');


-- Six months --------------------------------------------------------------------------
update public.answer_telemetry set created_at = now() - interval '6 months 1 second' where request_id = 'req-1';
select public.delete_expired_answer_telemetry();
select results_eq($$select request_id from public.answer_telemetry$$, $$values ('req-2')$$,
  'only the row older than 6 months is deleted');
select is((select count(*)::int from public.answer_telemetry_calls), 1, 'its calls go with it');

select * from finish();
rollback;
