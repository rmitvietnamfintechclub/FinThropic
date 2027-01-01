# Permission review of the pilot site

Every rule of [PERMISSIONS.md](PERMISSIONS.md), checked for PBI-026 with `bun run check:permissions`. Site https://finthropic.rmitvietnamfintechclub.com at commit `755eed1`, on the production database, 28 Dec 2026.

**Result: no permission rule fails, so the permission review does not block the pilot.** Three Admin searches timed out in the full run and passed when repeated (below).

## Results

| Caller              | Checks | Failed                            |
| ------------------- | ------ | --------------------------------- |
| Guest               | 37     | 0                                 |
| Member              | 46     | 0                                 |
| EBMB                | 46     | 0                                 |
| Admin               | 47     | 3 timed out, passed when repeated |
| Deactivated account | 39     | 0                                 |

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

The deactivated account was signed in when the Admin deactivated it. Its next request was refused, and signing in again gave 403.

The three Admin searches (keyword, BM25, vector) answered 500, `canceling statement due to statement timeout`: the database stops a query after 8 s. Repeated directly minutes later, each returned as many EBMB passages as for the EBMB account (37 of 50, 68 of 100, 34 of 50). The slowness is tracked in #556.

Request ids from the live site, to find the calls in the logs:

| Call                                    | Guest                                  | Member                                 | EBMB                                   | Admin                                  | Deactivated                            |
| --------------------------------------- | -------------------------------------- | -------------------------------------- | -------------------------------------- | -------------------------------------- | -------------------------------------- |
| GET /api/documents                      | `b66b8f6f-19a0-4022-963e-e4cff974c31a` | `d6fc1c61-600a-481f-a98b-1e67bc1b4292` | `c4a80ea7-7f65-47a2-9185-025ca171f4bc` | `a06dbdd4-b848-4c2c-8b4e-1956a607afe0` | `05b794f3-fe37-45e0-888a-a3778a9b5bc4` |
| GET /api/users                          | `fc92e8c9-0107-4ab2-927f-54d57bebb11b` | `26e7ab8a-41ff-44b7-afbb-4c6d1eaedd4c` | `a58303ac-56ca-45b7-b8a4-29673f4d63f2` | `4d3318f8-6b7a-42a7-a02a-080f5ca368f8` | `15d41e5a-49bc-4959-81ae-8aa911546d7a` |
| GET /api/audit                          | `d238f18a-10e2-4699-8cd0-a5a07cae4a67` | `c15ff8d2-2435-474a-a62d-31b2d2818502` | `77915ca1-2ffb-4137-ae15-349807b314a8` | `f7b5c66a-5bf7-4018-a722-9d5c1dd7c642` | `6f8e10ef-7cc5-4521-8dad-51d8d34784d6` |
| GET /api/conversations                  | `1a66d8a1-5ed2-418f-bec9-dd948f9f98ce` | `0a019b73-b8d6-421e-b2e3-38a4f3e4a250` | `efc66864-9141-47ee-b77e-36abd3b4494d` | `8dca1f21-5644-4b1f-8425-54165dce9dd5` | `2ad65197-fa2d-4d7f-bd3c-ea4effb4c1a3` |
| GET /api/citations/:id, an EBMB passage | not tried                              | `4d1526ef-0f11-4b52-a8c0-f746132e2b5c` | `c7f2a7e9-2a0c-459a-bab3-ca97894e9c21` | `7b469d02-64cd-4462-b90d-8208ede0ffbf` | not tried                              |

## Sign-off

Signed by the Project Leader: Nguyen Quoc Khanh, 28 Dec 2026.

## Not covered

- A question to the bot. The check asks no AI model anything. What the bot may read is decided by the search functions above, which were checked.
- The deactivated account inside a running answer.
