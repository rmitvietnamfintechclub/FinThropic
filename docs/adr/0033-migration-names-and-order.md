# 0033 Migration names and order

Status: accepted
Date: 2026-12-07   Decided by: Quoc Khanh (Project Leader)

## Context
Migrations were named with a counter (`0012_name.sql`). Everyone took the next free number when
they opened a branch, so pull requests open at the same time took overlapping numbers and had to
merge in number order or be renumbered (#303, #324 and #351 in Sprint 2). Without a flag,
`supabase db push` refuses a file whose version is older than the last applied one: "Found local
migration files to be inserted before the last migration on remote database" (checked on a local
stack with CLI 3.4.0). Order only changes the result when two migrations change the same table or
function; the counter did not protect against that, and Git does not flag it.

## Options
1. Keep the counter and merge in number order: one slow pull request holds back every later one,
   or someone renumbers.
2. Keep the counter and renumber at merge time: extra commits, and a renamed file that has already
   run on a database is applied twice.
3. Name new files by time with `supabase migration new <name>`, and apply files that arrive late
   with `supabase db push --include-all`.

## Decision
Option 3.
- A new migration is created with `supabase migration new <name>`, which names it
  `<UTC timestamp>_<name>.sql` (for example `20261206180201_add_x.sql`). Two people never get the
  same name.
- The files already numbered `0001` to `0015`, merged or open, keep their names. Renaming a file
  that has run changes its version, and the database would apply it again.
- Migrations are applied to the hosted Supabase project with `supabase db push --include-all`,
  which applies every file missing from the migration history, older ones included. Checked on a
  local stack: without the flag the push stops; with it the late file is applied.
- A pull request merges when it is ready, not in name order.
- The reviewer of a migration checks that no other open pull request changes the same table,
  function or policy. If one does, the two authors agree which merges first and the second merges
  `main` into its branch and re-runs `supabase db reset` and `supabase test db`.

## Consequences
- No more renumbering, and no pull request waits for an unrelated one.
- Numbered and timestamped names sort together correctly (`0015_...` before `2026...`), so
  `supabase db reset`, CI and a new local database apply them in the same order.
- A late file runs after newer ones on the hosted project but before them on a fresh database. This
  is safe only while the two do not touch the same object, which is why the reviewer check stays.
- Forward-only stays (`docs/OPERATIONS.md`): never edit or rename a merged migration.
