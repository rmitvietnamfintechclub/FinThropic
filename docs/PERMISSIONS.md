# Permissions

Who may do what (proposal Appendix B). Document reading by level is in [MODELS.md](MODELS.md#who-can-read-which-documents); each route's rule is in [ENDPOINTS.md](ENDPOINTS.md).

## By caller

| Caller              | Documents it can read          | Uploads and manages documents | Manages accounts | Conversations                                              |
| ------------------- | ------------------------------ | ----------------------------- | ---------------- | ---------------------------------------------------------- |
| Guest (no session)  | none                           | no                            | no               | none                                                       |
| Member              | `member` level                 | no                            | no               | own only                                                   |
| EBMB                | `member` and `ebmb` levels     | no                            | no               | own only                                                   |
| Admin               | all levels                     | yes                           | yes              | own only: an Admin cannot read anyone else's conversations |
| Deactivated account | none, from the next request on | no                            | no               | none (kept, not readable)                                  |

A deactivated account is refused on every request, not only at sign-in: `authService.getSession` returns no session for it, the same as for a guest.

## Responses

| Caller       | Route for signed-in people                                                                      | Admin-only route      |
| ------------ | ----------------------------------------------------------------------------------------------- | --------------------- |
| Guest        | 401 `unauthenticated`                                                                           | 401 `unauthenticated` |
| Deactivated  | 401 `unauthenticated`                                                                           | 401 `unauthenticated` |
| Member, EBMB | allowed (chat and citations also need the privacy notice accepted, else 403 `consent_required`) | 403 `forbidden`       |
| Admin        | allowed (same consent rule)                                                                     | allowed               |

A refused request does nothing: no read, no write, no audit row.

## Testing a rule

`web/src/test/permissions.ts` calls a real route file as `guest`, `member`, `ebmb`, `admin` or `deactivated`, with only the auth module faked, so the route's real `withAuth`, `withRole` and `withConsent` decide:

```ts
vi.mock(
  "@/server/modules/auth",
  async () => (await import("@/test/permissions")).fakeAuthModule,
);

const response = await callAs("member", GET, {
  url: "http://localhost/api/audit",
});
expect(response.status).toBe(403);
```

`expectedFor(caller, allowed)` gives the status and error the tables above expect. `web/src/test/permissions.test.ts` holds one line per route and method and runs every caller against it. It loads every `app/api/**/route.ts` itself, so CI fails when a route has no line there. Database rules (Row Level Security by level, own conversations only) are tested in `supabase/tests/`.

## Checking a running site

`web/scripts/check-permissions.ts` signs in to a running site and checks every rule above, through the site and straight against the database API. It prints one line per check with the request id, and exits 1 when a rule fails. It asks no AI model anything, so it costs nothing, and it changes nothing apart from deactivating `leaver`. The last result is in [PERMISSION_REVIEW.md](PERMISSION_REVIEW.md).

1. Write the test accounts to a file outside the repository: `{"member": {"email": "…", "password": "…"}, "ebmb": {…}, "admin": {…}, "leaver": {…}}`. `member` and `ebmb` are required, must have accepted the privacy notice and must each have a conversation. `leaver` is an active made-up account that the Admin deactivates during the run. Never use a person's account.
2. From `web/`:

```bash
CHECK_SITE_URL=https://finthropic.rmitvietnamfintechclub.com \
CHECK_SUPABASE_URL=https://<project>.supabase.co \
CHECK_SUPABASE_ANON_KEY=<anon key> \
CHECK_ACCOUNTS_FILE=/path/outside/the/repo/accounts.json \
bun run check:permissions
```
