# 0039 Deploy production on every green merge, after its migrations

Status: accepted
Date: 2026-12-15   Decided by: Project Leader

## Context
Vercel Git deployments were turned off while the repository was private, because Vercel Hobby built only the account owner's commits (ADR 0012). ADR 0013 made the repository public and left them off, to revisit. Since then production is deployed by hand, so merged work waits until someone remembers to release it. Migrations reach production only after an approval in `db-deploy` (#248), so a deploy started straight from a merge can go live before its migration and call tables or functions production does not have.

## Options
- **(a) Turn Vercel Git deployments back on for `main`:** no code, but Vercel builds on the merge itself, before CI on `main` and before the migration approval.
- **(b) A workflow that calls a Vercel deploy hook after CI, or after `db-deploy` when the merge has a migration:** about 60 lines of workflow and one secret; production never runs code ahead of its schema.
- **(c) Keep deploying by hand:** no change, but releases depend on someone remembering and the club account being at hand.

## Decision
(b). `.github/workflows/deploy.yml` runs when CI or `db-deploy` completes on `main`. After CI it deploys unless the commit adds a migration or a `db-deploy` run is still open; after a successful `db-deploy` it deploys. The hook builds the newest `main`, so a skipped run loses nothing. Vercel Git deployments stay off, so there are still no preview builds per branch. The hook URL lives only in the GitHub environment `vercel-production` (deployment branches `main` only, no reviewer).

## Consequences
- Every green merge reaches https://finthropic.vercel.app within minutes; nobody deploys by hand.
- A merge with a migration goes live only after a production reviewer approves `db-deploy` (`docs/OPERATIONS.md`).
- A red `main` deploys nothing; fix forward or roll back (`docs/OPERATIONS.md`, Roll back production).
- The hook URL can start builds: if it leaks, delete it in Vercel (Settings, Git, Deploy Hooks), make a new one and replace the secret.
