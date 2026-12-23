# Permission review of the pilot site

Every rule of [PERMISSIONS.md](PERMISSIONS.md), checked for PBI-026 with `bun run check:permissions`. Site https://finthropic.vercel.app at commit `a5ec4a0`, on the production database, 24 Dec 2026.

**Result so far: no rule fails. The pilot does not start until the two open rows below pass and the review is signed.**

## Results

| Caller              | Where                                             | Checks | Failed |
| ------------------- | ------------------------------------------------- | ------ | ------ |
| Guest               | live site                                         | 37     | 0      |
| Member              | live site                                         | 46     | 0      |
| EBMB                | live site                                         | 46     | 0      |
| Admin               | local production build, same commit, made-up data | 47     | 0      |
| Deactivated account | local production build, same commit, made-up data | 39     | 0      |

| Rule                                                  | Guest      | Member                | EBMB    | Admin   | Deactivated |
| ----------------------------------------------------- | ---------- | --------------------- | ------- | ------- | ----------- |
| Reads `member` documents                              | refused    | allowed               | allowed | allowed | refused     |
| Reads `ebmb` documents and their passages             | refused    | refused               | allowed | allowed | refused     |
| Keyword, BM25 and vector search return EBMB passages  | none       | none                  | yes     | yes     | none        |
| Opens a citation of an EBMB document                  | 401        | refused, no name sent | allowed | allowed | 401         |
| 10 routes for signed-in people                        | 401        | allowed               | allowed | allowed | 401         |
| 13 Admin routes (accounts, documents, audit log)      | 401        | 403                   | 403     | allowed | 401         |
| 6 Admin pages                                         | to sign-in | to chat               | to chat | allowed | to sign-in  |
| Opens, renames or deletes someone else's conversation | 401        | 404                   | 404     | 404     | 401         |
| Changes a document or the own role in the database    | not tried  | refused               | refused | refused | not tried   |
| Lists the stored files                                | refused    | refused               | refused | refused | refused     |

The deactivated account was signed in when the Admin deactivated it. Its next request was refused, signing in again gave 403, and its conversation was still in the database.

Request ids from the live site, to find the calls in the logs:

| Call                                    | Guest                                  | Member                                 | EBMB                                   |
| --------------------------------------- | -------------------------------------- | -------------------------------------- | -------------------------------------- |
| GET /api/documents                      | `596506e0-d9f0-44ff-be1b-b69937b6e6ac` | `5ce22739-3688-409c-acb1-cea9d903c468` | `7b182629-4047-4c30-af40-3c69b43282c4` |
| GET /api/users                          | `4ac9bda9-6605-4bb2-bcdc-b718afd6c32b` | `4766635b-2395-4238-83fc-553a26946b3a` | `4029256d-3d6d-4e28-be87-8ae80ad51880` |
| GET /api/audit                          | `64cd0390-3a0a-4f51-bbb9-393ac9a8d51b` | `868e8dd1-9469-4f7d-a9df-d458d383e939` | `1db6523d-6627-43a8-8e1c-eaa2a1588f4c` |
| GET /api/conversations                  | `e76216ad-242b-4ffb-9235-22075d2ca36e` | `01710a65-0fd7-4488-8fad-ba10717f82a0` | `125fb05a-4c9b-47f0-8e80-3cfc428112d4` |
| GET /api/citations/:id, an EBMB passage | not tried                              | `b005acf8-619e-4d67-ba88-8efdc50a9c29` | `f4bf2467-016a-4ea9-b049-368c79ecbddf` |

## Still open

- [ ] Admin on the live site: sign in and open Accounts, Documents and Audit log.
- [ ] Deactivated account on the live site: with the test Member signed in on a second browser, deactivate it on the Accounts screen. Its next click must lead to sign-in, and signing in again must be refused.
- [ ] Signed by the Project Leader: name and date.

## Not covered

- A question to the bot. The check asks no AI model anything. What the bot may read is decided by the search functions above, which were checked.
- The deactivated account inside a running answer.
