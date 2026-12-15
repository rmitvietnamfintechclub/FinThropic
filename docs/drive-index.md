# Index club Drive

Use **Actions → Index club Drive → Run workflow** on protected `main`. Choose **preview** first. Both modes require approval in the GitHub `production` environment. The job runs only on dispatch. It never changes Vercel or uploads originals to Supabase Storage.

## Configure once

The Project Leader or Backend 1 configures the environment. Keep required reviewers and the main-only deployment policy enabled. Never put credentials in dispatch fields, the repository or chat.

1. Enable the Google Sheets and Drive APIs for a dedicated reader service account. Share only the approved list and approved source files with that account as Viewer. Restrict sheet editing to trusted approvers.
2. Add environment secrets `DRIVE_READER_JSON` (the complete service account JSON) and `DRIVE_SHEET_ID` (the ID of the file-list spreadsheet). Preview uses only these credentials.
3. For indexing, confirm that `SUPABASE_PROJECT_ID` and `SUPABASE_SECRET_KEY` belong to the same production project. Reuse the existing [server key](https://supabase.com/docs/guides/getting-started/api-keys) (`sb_secret_…` or legacy `service_role`). The importer receives neither the deployment access token nor the database password. Verify that `GEMINI_PAID_API_KEY` belongs to the approved billing project. Secret names alone cannot establish either project identity.
4. Leave `ADMIN_PROFILE_ID` unset if the project has exactly one active admin. Otherwise set this optional environment secret to the intended active admin's user UUID. An invalid or inactive selection, no active admins or an ambiguous choice stops indexing before file downloads, writes or embedding requests. Preview needs no admin.
5. Set the environment **variable** `DRIVE_INDEX_MAX_CENTS` to the approved maximum per dispatch in whole US cents. Leave it unset to disable indexing.

## Preview and approve

Preview ignores the spending input. It reads [three sheet ranges](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet) from columns A through J. Each needs unique headers including `Name`, `Type`, `Level` and `Link`. Use a full Google file URL with `/d/<id>` as the displayed link. Files must have level EBMB. Member and Social content must have level Member. Note-only rows are ignored. Invalid levels, repeated Drive IDs and invalid supported-file links stop the run before writes.

The job [downloads files or exports native Docs and Sheets](https://developers.google.com/workspace/drive/api/guides/manage-downloads) into temporary folders. It supports PDF, DOCX, GDOC, XLSX and CSV. Each supported row must match the Drive MIME type for that format or its native Google equivalent. A mismatch fails the row before download. Google export limits and sharing permissions still apply. Use the yearly naming and heading rules in [DOCUMENTS.md](DOCUMENTS.md) for social inputs. The job prepares private copies and verifies their chunk text. It counts unsupported types separately. Preview parses the full list without checking the current database, calling Gemini or saving files as artifacts.

Read the Actions summary. Investigate failed tab and row numbers against the private sheet. Check the supported count, omitted types, levels, chunk volume and estimated cost. The summary shows only the first 50 failures. A failed run or missing summary is incomplete.

## Index and resume

Select **index** and enter a positive `max_cents` within the configured ceiling. The default is zero. Approve the exact branch, mode, cost and current sheet. Do not edit the list during the run.

- The worker reserves 2,048 input tokens per text at $0.15 per million tokens before **each attempt**, including retries. See the [model limits and price](https://ai.google.dev/gemini-api/docs/models/gemini-embedding-001). Check these assumptions before enabling a run. The preview estimate uses four characters per token. The reservation uses the full input limit, so the job may stop well below the requested dollar amount. This limits embedding requests at those rates, not total account charges or other services.
- Each dispatch has a fresh limit. The job checks capacity before starting a document. If a retry exhausts the limit, that document can be marked failed. Fix failures and **dispatch again** with a newly approved limit. GitHub's re-run button cannot restart paid processing. Drive reads retry transient errors. Gemini retries use the worker's backoff.
- Ready rows with the same revision marker and chunks skip download and embedding. A metadata-only revision with unchanged content, title, model and pipeline version updates its marker without reserving embedding budget. New byte-identical files of the same type in the same tab can share one indexed copy when Drive provides a SHA-256 checksum. Social files always go through separate preparation from ordinary Member files. Native exports may lack this checksum. The job keeps existing document identities. It does not consolidate older duplicates.
- A changed or missing level or removed tracked ID requires manual reconciliation. **Stopping the job does not revoke existing access.** Have an authorized operator restrict affected rows immediately if their visibility must change. A Drive permission failure also leaves previously indexed data in place.
- A fresh run retries incomplete files under the same document IDs. Wait for the worker's processing lock to expire after an interruption. A run can partially succeed. Reverting the workflow does not undo data writes or API charges.

## Before connecting the website

Require a successful run and check the counts of ready files per level and verified chunks. Compare five Member and five EBMB documents to the sheet. Check actual database usage against the project limit in Supabase. The reported vector payload excludes text, other tables, indexes and database overhead. Dispatch again to confirm unchanged files need no embedding calls. Verify one board-only answer is unavailable as Member and correctly cited as EBMB, and test a social post citation. The release owner can then switch the site to production. The job never performs that switch.

[Decision and storage semantics](adr/0038-drive-index.md)
