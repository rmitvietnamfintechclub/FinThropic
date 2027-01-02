# Operations

How the app is deployed, rolled back and protected. Owner: Backend 2 (runbook), Project Leader (secrets).

## Environments

| Environment | Where | Built from | Supabase project | Keys |
| --- | --- | --- | --- | --- |
| Local | `bun run dev` on a laptop | working copy | test project, or local `supabase start` | `web/.env.local` (git-ignored), copied from `.env.example` |
| Preview | none by default; the club account can deploy a branch by hand when a reviewer needs it | a branch, on request | **test** project | Preview variables in Vercel: test URL, test anon key, test secret key, a separate Gemini key with a low quota |
| Production | https://finthropic.rmitvietnamfintechclub.com (`finthropic.vercel.app` still opens the same site) | `main`, deployed after every green merge (below) | **production** project | Production variables in Vercel; the production secret key exists only here |

Rules:
- Preview and Production variables are separate in Vercel. A preview never holds a production key.
- `NEXT_PUBLIC_*` values reach the browser; only the Supabase URL and anon key may be public. `SUPABASE_SECRET_KEY`, `GEMINI_API_KEY` and `OPENAI_COMPATIBLE_API_KEY` stay on the server; `bun run check:bundle` fails the build if one reaches the browser output.
- `OPENAI_COMPATIBLE_*` variables (`OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`) may be set in Vercel Production for OpenAI (`https://api.openai.com/v1`) only, for the rewrite, rerank and answer steps; embeddings stay on Gemini. Members' questions and the matching club text, EBMB documents included, may be sent to it. Any other provider, and Preview, still needs the Head of Technology's approval first.
- Evaluation and benchmark runs leave `AI_CHAT_FALLBACK_MODEL` unset so results stay single-model.
- The ingest worker reads `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `GEMINI_PAID_API_KEY` (the paid key; without it the run stops before the first file) at run time, plus optional rate-limit overrides `EMBEDDING_TOKENS_PER_MINUTE` (default `30000`), `EMBEDDING_TEXTS_PER_MINUTE` (default `100`) and `EMBEDDING_TEXTS_PER_DAY` (default `1000`, per run) — raise these for the paid key — and `PROCESSING_LOCK_TIMEOUT_SECONDS` (default `1800`, 30 min; locks older than this are treated as dead after a crash and reclaimed atomically on the next run, #300). They belong in the worker's environment (GitHub Actions secrets/variables), never in `web/.env.local`, and the worker never uses the `NEXT_PUBLIC_` prefix, which only means something to a Next.js build. `SUPABASE_SECRET_KEY` is the `service_role` key and bypasses Row Level Security.
- The app stops at start if a variable is missing or malformed (`server/config/env.ts`), so a misconfigured deploy fails loudly instead of running half-configured.

## Supabase project settings

Set by hand in the dashboard of each hosted project (test and production). `supabase/config.toml` sets the same things for local Supabase only.

| Setting | Dashboard | Value | Why |
| --- | --- | --- | --- |
| Allow new users to sign up | Authentication, Sign In / Providers | **Off** | Accounts are created by an Admin only (PBI-015). With it on, anyone with the public anon key could create an auth user; such a user has no profile and gets 401, but should not exist. Admin invitations still work. |
| SMTP | Authentication, Emails, SMTP Settings | the club's email provider | Each account an Admin creates sends an invitation email (`POST /api/users`). The built-in email service sends only a few emails an hour, so account creation fails (500, and the account is undone) after the first few. Set this first: on the free plan Supabase refuses our email templates while the built-in service is used (checked 22 Dec 2026), and its own emails do not lead to `/set-password`. Resending an invitation (`POST /api/users/:id/invitation`) sends one too, and answers 429 `rate_limited` when the limit is reached. |
| Minimum password length | Authentication, Sign In / Providers, Email | **15** | The one password rule (#362). The same number as `minimum_password_length` in `supabase/config.toml` and `NEW_PASSWORD_MIN_LENGTH` in `web/src/contracts/accounts.dto.ts`; change all three together. Leave "Password requirements" empty. |
| "Reset password" email template | Authentication, Emails | subject "Reset your FinThropic password", body the contents of `supabase/templates/recovery.html` | The reset link opens `/set-password` with the token hash (#238). Supabase's default template sends its own link, which ends on "This link doesn't work". Paste it in the dashboard: `supabase config push` would also send the local `site_url` (`http://127.0.0.1:3000`), and every invitation and reset link would point there. |
| "Invite user" email template | Authentication, Emails | subject "You are invited to FinThropic", body the contents of `supabase/templates/invite.html` | The invitation link opens `/set-password` with the token hash (#398), where the person chooses a password and then signs in. Like the reset link, it works once, for one hour (`otp_expiry`); after that an Admin sends a new invitation (#236). Paste it in the dashboard, for the same reason as the reset template. |
| Site URL and redirect URLs | Authentication, URL Configuration | the deployment's URL | Both email templates build their link from the Site URL (`{{ .SiteURL }}/set-password`), so with `http://localhost:3000` (the test project's on 11 Dec 2026) every invitation and reset link points to the reader's own computer. The links pass no redirect, so the redirect URL list does not affect them. |

Locally, no email leaves the machine: Supabase catches it in its mail viewer (`supabase status` prints the URL, usually http://127.0.0.1:54324), which shows the invitation link.

## Local database

Each developer runs Supabase on their own machine with the Supabase CLI and Docker. The schema comes only from `supabase/migrations/`, so every local database is the same.

Requirements: Docker running (Docker Desktop or OrbStack) and the Supabase CLI (`brew install supabase/tap/supabase`; other systems: the Supabase CLI install page).

Run from the repository root:

| Task | Command | Note |
| --- | --- | --- |
| Start | `supabase start` | the first start downloads the images and takes a few minutes; prints the API URL, keys and Studio URL |
| Show the URL and keys again | `supabase status` | |
| New migration | `supabase migration new <name>` | creates `supabase/migrations/<UTC timestamp>_<name>.sql` (ADR 0033) |
| Reset | `supabase db reset` | drops the local database, applies every migration in order, then `supabase/seed.sql` |
| Run database tests | `supabase test db` | pgTAP tests in `supabase/tests/` |
| Stop | `supabase stop` | keeps the data; `supabase stop --no-backup` deletes it |

Studio (the local dashboard) runs at http://127.0.0.1:54323 while Supabase is started.

To point the app at the local database, copy `web/.env.example` to `web/.env.local` and fill it from `supabase status`: `NEXT_PUBLIC_SUPABASE_URL` = API URL, `NEXT_PUBLIC_SUPABASE_ANON_KEY` = anon (publishable) key, `SUPABASE_SECRET_KEY` = service_role (secret) key. These local keys are not secrets of any real project, but `.env.local` is still never committed.

Rules:
- Migrations are forward only: never edit or rename a merged migration; fix it with a new one.
- New migrations are named by time with `supabase migration new` (ADR 0033). The numbered files `0001` to `0015` keep their names.
- The hosted Supabase projects get migrations only from the `db-deploy` workflow, which runs `supabase db push --include-all`, so a file that merged late still runs (ADR 0033).
- `supabase/seed.sql` holds synthetic data only: no real emails, names or club documents.

## Test project and intern accounts

The test project is a Supabase project separate from production, with synthetic data only: the files in `fixtures/public/` and test accounts (PBI-014.2). Interns (Design System and usability tests) use it at Member level, so they read ready member documents and nothing at EBMB level.

- Local: `supabase db reset` adds two intern accounts from `supabase/seed.sql`, `intern1@example.test` and `intern2@example.test`, Member, consent pending. Their password is in `seed.sql` and works on local databases only.
- Hosted (with #248): the `db-deploy` workflow applies the migrations (see Database migrations on hosted projects). It never passes `--include-seed`, because the seed password is public in this repository. Interns are RMIT students, so an Admin invites each one with their `@rmit.edu.vn` email at Member level, from the accounts screen once #358 adds the semester field (until then, `POST /api/users` with `{name, email, role: "member", semester}`). The intern sets a password from the invitation email (`/set-password`, #398); no password is written down, except for the shared intern account below. Then upload the files in `fixtures/public/`.
- Shared intern accounts (Project Leader's decision, 11 and 12 Dec 2026): five Member accounts on the test project, `s111111@rmit.edu.vn` to `s555555@rmit.edu.vn`, not tied to a person. These addresses have no mailbox, so they get no invitation and "forgot password" reaches nobody: the Project Leader creates them with the Auth admin API (a confirmed user with a password, its `profiles` row, and an `account.create` audit event with no actor) and keeps the passwords in the club's account document (see Access), which interns are given access to. Interns copy the password from there rather than retype it (five wrong tries lock that IP and email for 15 minutes), and never change it, since a change signs out everyone using the account; if one stops working, tell the Project Leader. Consent (#108) is per account, so the first intern to sign in accepts it for everyone on that account. Allowed only because this project holds synthetic data only. If real club data is ever found here, change the passwords at once.
- Check (TC2): signed in as an intern, only the ready member files from `fixtures/public/` are listed and cited.

## Vercel project settings

Project `finthropic` in the club's Vercel account (team "rmitvietnamfintechclub's projects", Hobby plan), connected to this repository. The club domain `rmitvietnamfintechclub.com` is managed in the same account (Vercel DNS), so the custom domain needs no DNS change outside Vercel. Until Supabase and Gemini keys exist (PBI-002, PBI-004), all four variables hold placeholders.

| Setting | Value | Why |
| --- | --- | --- |
| Root Directory | `web` | the Next.js app lives there |
| Framework | Next.js (detected) | |
| Install Command | detected from `bun.lock` (`bun install`); if not, `bun install --frozen-lockfile` | same lockfile as CI (ADR 0002) |
| Node.js version | 22.x (from `engines.node` in `web/package.json`, which overrides the dashboard) | same major as `.node-version` and CI |
| Production branch | `main` | trunk-based |
| Automatic deployments | Vercel Git deployments off (`web/vercel.json`, `git.deploymentEnabled: false`); production is built by the deploy hook `github-actions-cd` (ref `main`) | `.github/workflows/deploy.yml` calls the hook only after CI and the migrations (ADR 0039), and no preview is built per branch |
| Function region | `sin1` (Singapore), set in `web/vercel.json` | next to both Supabase projects (`ap-southeast-1`); in `iad1`, the Vercel default, every database call crosses the Pacific, and a chat answer took 5.6 to 11.1 s instead of 1.8 to 4.5 s (measured 18 Dec 2026) |
| Git fork protection | on | a fork PR cannot read our variables |
| Deployment protection | Vercel Authentication on preview and deployment URLs; the production URL is public | a preview link opens only for someone signed in to the club's Vercel account; share one with a Shareable Link |
| Custom domain | `finthropic.rmitvietnamfintechclub.com` | the club's own address (PBI-025); `http://` redirects to HTTPS |

HTTPS is forced by Vercel (308 redirect). `*.vercel.app` sends `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`; a custom domain gets `max-age=63072000` for its own host. The app adds the other security headers itself (`web/next.config.ts`, ADR 0010). The Content Security Policy of pages has a fresh nonce per request and is set in `web/src/proxy.ts`; API routes get a fixed one from `web/next.config.ts` (ADR 0032). Check with `curl -sI <url>/ | grep -i content-security-policy`.

## Deploy production

Automatic (ADR 0039). When CI passes on `main`, `.github/workflows/deploy.yml` calls the Vercel deploy hook, which builds the newest `main` for production. If the merge adds a migration, or a `db-deploy` run is still waiting or running, it waits: the deploy starts when `db-deploy` succeeds, after a production reviewer approves it (below). Nothing is deployed while CI on `main` is red or `db-deploy` fails.

After a merge: Actions, **deploy**, check the run is green, then run the checks below on https://finthropic.rmitvietnamfintechclub.com. A skipped deploy says why in its log.

By hand, only when the workflow cannot run (the club account): Vercel dashboard, project `finthropic`, Deployments, **Create Deployment**, branch `main`. A branch can be deployed the same way as a preview (with Preview variables) when a reviewer needs to click through a change.

Setup, once: deploy hook `github-actions-cd` for branch `main` (Vercel, project Settings, Git, Deploy Hooks); its URL as secret `VERCEL_DEPLOY_HOOK` in the GitHub environment `vercel-production` (deployment branches `main` only, no reviewer). The URL can start builds: if it leaks, delete the hook, make a new one and replace the secret.

## Check a deployment

```
curl -sI https://<deployment-url>/ | grep -iE "strict-transport|x-content-type|x-frame|referrer|permissions"
curl -s https://<deployment-url>/api/health
```
Expected: the four app headers plus HSTS; `/api/health` returns 200 with `"status":"ok"`.

## Database migrations on hosted projects

Migrations reach the hosted Supabase projects only through the `db-deploy` workflow (`.github/workflows/db-deploy.yml`, #248). Nobody runs `supabase db push` against a hosted project from a laptop, and nobody changes tables in the dashboard.

What happens when a pull request that adds a file to `supabase/migrations/` merges to `main`:
1. The `test` job links the test project, prints what it would apply (`supabase db push --remote --include-all --dry-run`), applies it (`--yes`; `--include-all` is ADR 0033), then prints `supabase migration list --remote`. It never seeds: `supabase/seed.sql` is for local databases only.
2. If that passes, the `production` job waits. One of the `production` environment's required reviewers, Dang Khoa (Backend 1) or Quoc Khanh (Project Leader), opens the run (Actions, db-deploy), reads the test job's log, and clicks **Review deployments**, **Approve and deploy**. The same steps then run against production.
3. Check the last step of the production job: every file on `main` is in both the Local and the Remote column.

A run can also be started by hand from `main` (Actions, db-deploy, **Run workflow**): the first time, once the environments are set up, so each project gets every migration on `main`, and again after a secret changes. If a run fails, read its log and fix the cause with a new migration in a pull request (forward only).

Setup, once, by a repository admin and a Supabase organisation owner:

| What | Where | Value |
| --- | --- | --- |
| Production Supabase project | the club's Supabase organisation | separate from the test project (#104), region Singapore (`ap-southeast-1`), the closest to Vietnam; it starts empty and gets its schema only from this workflow |
| Dashboard settings | each hosted project | sign-ups off, the club's SMTP, Site URL and redirect URLs (see #248) |
| GitHub environment `test` | repository Settings, Environments | secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID` of the test project; no reviewer; deployment branches `main` only, so an unmerged migration never reaches it |
| GitHub environment `production` | repository Settings, Environments | the same three secrets for the production project; required reviewers Backend 1 and Project Leader, where one approval is enough; deployment branches `main` only |
| Vercel variables | project `finthropic`, Environment Variables | Production: the production URL, anon key and secret key. Preview keeps the test project |

`SUPABASE_PROJECT_ID` is the project ref (Project Settings, General). `SUPABASE_DB_PASSWORD` is the database password set when the project was created. `SUPABASE_ACCESS_TOKEN` is a personal access token (Account, Access Tokens) of someone with production access: it can manage every project that account can reach, so rotate it when that person leaves the team. A leaked password or token is handled like any other secret (below), then replaced in the GitHub environment. No production key goes in the repository, in Preview or in a `.env.local`.

## Scheduled jobs

The database runs these itself with Supabase Cron (the `pg_cron` extension, enabled by a migration), the same way in local, test and production. The schedules are set in migrations, never in the dashboard, and are in UTC.

| Job | Schedule (UTC) | What it does |
| --- | --- | --- |
| `delete-expired-chat-history` | `0 20 * * *` (03:00 in Vietnam) | deletes chat messages older than 6 months, and conversations left empty, as the privacy notice says (#328, `docs/MODELS.md`) |
| `delete-expired-document-requests` | `10 20 * * *` | deletes requests for a missing document 6 months after they were sent (#390, `docs/MODELS.md`) |
| `delete-expired-answer-telemetry` | `20 20 * * *` | deletes the numbers about each answer after 6 months (ADR 0046, `docs/MODELS.md`) |
| `delete-old-cron-run-history` | `30 20 * * *` | deletes run history older than 30 days: pg_cron never deletes its own |

To check the last runs, use the SQL editor (Studio locally, the dashboard on a hosted project):

```
select j.jobname, r.status, r.start_time, r.return_message
  from cron.job_run_details r join cron.job j using (jobid)
 order by r.start_time desc limit 10;
```

Each job's last run should show `succeeded`. A `failed` run gives the error in `return_message`. Fix the cause with a new migration in a pull request; the job tries again the next night.

## Answer telemetry

Off by default. It saves ids, counts, scores, times, tokens and an estimated cost for each question, never the text (ADR 0046).

- **Turn on:** apply the migration first, then set `CHAT_TELEMETRY_ENABLED=true` in Vercel and redeploy. Without the table, answers still work and the log shows `chat.telemetry_not_saved`.
- **Turn off:** set it to `false` or remove it, and redeploy. This is the rollback: answers do not depend on the table.
- **Remove the table:** turn it off first, then ship this as a new migration. It deletes every saved number.

```sql
select cron.unschedule('delete-expired-answer-telemetry');
drop function public.delete_expired_answer_telemetry();
drop function public.save_answer_telemetry(jsonb, jsonb);
drop table public.answer_telemetry_calls, public.answer_telemetry;
```

To see where slow or failed questions lost their time, in the SQL editor:

```sql
select outcome, failed_step, error_kind, count(*),
       percentile_cont(0.5) within group (order by search_ms) as search_ms,
       percentile_cont(0.5) within group (order by rerank_ms) as rerank_ms,
       percentile_cont(0.5) within group (order by answer_ms) as answer_ms
  from public.answer_telemetry
 where created_at > now() - interval '7 days'
 group by 1, 2, 3 order by 4 desc;
```

## Roll back production

1. Vercel dashboard, project, Deployments: find the last good production deployment.
2. Menu on that deployment, **Instant Rollback** (or **Promote to Production**). The domain points at it within seconds; nothing is rebuilt.
3. Open a `fix:` pull request for the cause (or revert the bad commit on `main`). Instant Rollback turns off automatic production deploys until a new deployment is promoted, so promote the fixed deployment when it is ready.
4. Write what happened in the sprint notes.

A database migration is not undone by a rollback. Migrations are forward only: fix with a new migration.

## A secret leaked

Act in this order; do not wait to find out whether someone used it.
1. **Rotate** the key at its source: Supabase dashboard (API keys), Google AI Studio (Gemini) or the OpenAI-compatible provider/router (`OPENAI_COMPATIBLE_API_KEY`). The old key stops working.
2. **Replace** it in Vercel (the right environment only) and redeploy; update local `.env.local` files.
3. **Remove** it from wherever it appeared (chat, PR comment, log). If it was committed, rewriting history does not make it safe: the rotation in step 1 is what protects us.
4. **Check** Supabase logs, the Gemini usage page and the OpenAI-compatible router logs (if configured) for use since the leak.
5. **Record** what leaked, when, and what was rotated, and tell the Project Leader. Repeat for each environment the key was in.

GitHub push protection blocks a push that contains a known secret format, and gitleaks in CI scans every pull request after the push (ADR 0013). If either fires: rotate first, then clean up.

## Free plan limits

The Supabase Free plan allows 1 GB of file storage and a 500 MB database (PBI-014.1). `python scripts/measure-limits.py <folder>` (from the repository root, with `ingest/requirements.txt` installed) parses and chunks each file with the worker's own steps, on your machine, and prints file names, sizes, chunk counts and the share of each limit; it never prints document text. The club's current files are all EBMB level and may not use the free key (#73), so the numbers below come from the synthetic files in `fixtures/public/`. MB here is 1,048,576 bytes.

Measured on 3 Dec 2026 with `python scripts/measure-limits.py fixtures/public`:

| File | Type | Size | Chunks |
| --- | --- | --- | --- |
| `budget.xlsx` | xlsx | 6.3 KB | 3 |
| `corrupt.docx` | docx | 0.0 KB | 0 (failed: not a valid DOCX) |
| `events.csv` | csv | 0.1 KB | 1 |
| `five-page-text.pdf` | pdf | 5.6 KB | 5 |
| `headings.docx` | docx | 37.2 KB | 3 |
| `mixed-text-and-picture.pdf` | pdf | 37.0 KB | 2 |
| `protected.xlsx` | xlsx | 2.0 KB | 0 (failed: password protected) |
| `scanned-no-text.pdf` | pdf | 81.2 KB | 0 (failed: no readable text) |
| **Total** | | **0.17 MB = 0.02% of 1 GB** | **14 chunks, about 0.10 MB = 0.02% of 500 MB** |

What one chunk costs in the database: the vector is 4 x 768 + 8 = 3,080 bytes; with the text, the two search columns, the indexes and the row, a full-size chunk (300 tokens, about 1,290 bytes of text) measured 13,976 bytes on Postgres 17 with the tables of `supabase/migrations/`. So 500 MB holds about 37,500 full-size chunks, and 18,000 chunks take about 240 MB (48%), of which 53 MB is vectors. The fixture chunks are shorter (about 6.3 KB each). The script does not count the schema, Auth and Storage tables every project already has; the Supabase dashboard shows the real database size. Re-measure the factors in the script if the `chunks` table, its indexes or the chunk size change.

## Ingest worker

`.github/workflows/ingest.yml` indexes what an Admin uploads (ADR 0042). It runs in the GitHub environment `test`, which needs `SUPABASE_PROJECT_ID`, `SUPABASE_SECRET_KEY` and `GEMINI_PAID_API_KEY`; without the last two it warns and does nothing.

- Start at once: set `INGEST_DISPATCH_TOKEN` in Vercel to a fine-grained GitHub token for this repository with only "Actions: read and write". Without it, files wait for the five-minute schedule.
- A file stuck in `processing`: open Actions, "Index uploads", and run it by hand. A run that was killed releases its files after 30 minutes.
- Run it against a local database: `SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SECRET_KEY=... GEMINI_PAID_API_KEY=... python -m worker` from `ingest/`.

## Load the listed Drive files

`scripts/load-drive-files.py` (#387) loads the rows of the file list into the `documents` bucket and table, with the level from the `Level` column. Run it from the repository root with `ingest/requirements.txt` installed:

For the curated Drive index, use the [protected Drive workflow](drive-index.md). It leaves originals in Drive. The commands below are the separate bucket upload path. Do not run both on the same collection.

The test project holds **synthetic files only**. Use a synthetic CSV with files from `fixtures/public/` for a test upload. Real club files go to **production only**, with the Project Leader or Backend 1 running the upload. Never use a production key for a local dry run.

1. Download the listed Drive folders into `fixtures/private/drive/` and export the three CSVs to `fixtures/private/file-list/` (both git-ignored). Keep the folder names, including year folders. For a single tab you can point `--drive` at the downloaded folder itself. Export Google Docs as DOCX. The loader ignores blank and note-only rows and refuses the `Unreadable` and `Require access` tabs.
2. Run the offline check below. Review the counts per level and type and every reason in `fixtures/private/load-drive-files/results-*.csv`. A missing or invalid level on a file row blocks the entire upload. Ask the Project Leader to correct the sheet.
3. After #395 deploys, the production operator sets `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `ADMIN_PROFILE_ID` in their environment, verifies the project and admin, and runs the second command. One operator uses one manifest. Preserve it across runs.

```sh
set -- fixtures/private/file-list/Files.csv fixtures/private/file-list/Member.csv 'fixtures/private/file-list/Social content.csv'
python scripts/load-drive-files.py --drive fixtures/private/drive --dry-run "$@"
# Production operator only, after reviewing the dry run
python scripts/load-drive-files.py --drive fixtures/private/drive --owner "${ADMIN_PROFILE_ID:?}" "$@"
```

Check five EBMB and five Member rows against the sheet. Run the same upload again with the same manifest and verify zero new files. After indexing, verify an EBMB-only question gets no information as a Member and cites the right file as EBMB.

To keep within the free plan, the script loads identical files at the same level once and rewrites each PDF over `--compress-pdf-over` MB (default 5) with Ghostscript (`gs`, `brew install ghostscript`). It uploads the smaller copy only when pymupdf reads the same text on every page. A file still over 20 MB is not loaded. The dry run compresses too, so its storage figures are real. Uploads run 4 at a time (`--concurrency`), and `--json <file>` saves the metrics printed at the end.

To benchmark on the test project, load only synthetic files into their own manifest, then delete them: `--sample 20 --manifest fixtures/private/load-drive-files/sample.json`, then `--undo fixtures/private/load-drive-files/sample.json` with the same keys. Keep the same inputs and order on a retry so the sample stays fixed.

Each file gets a `documents` row with status `uploading` and goes to `<documentId>/<file name>` in the bucket. The key uses an ASCII copy of the name because Storage refuses accents and brackets in keys; the table keeps the real name. The script leaves files in `uploading`, which the upload worker does not touch. A re-run skips a file already loaded with the same folder, name and content. It finds them in `fixtures/private/load-drive-files/manifest-<project host>.json`, one per project, so keep that file. A file whose content or level changed since it was loaded goes on the problem list, and you replace it by hand.

## Access

- Vercel: the club team owns the project. Members get access through the team, never through a shared password.
- Supabase: production access for the Project Leader and Backend 1 only; everyone else works on the test project.
- GitHub environment `production`: the Project Leader and Backend 1 are its required reviewers, so only they can let a migration reach production; either one can approve a run. Its secrets are readable only by a job that uses the environment.
- Account passwords stay in the club's account document, never in the repository, issues or chat.
