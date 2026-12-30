# 0020 A temporary local mock for screens whose routes are not built

Status: accepted; the mock was removed on 2026-12-30, when every mocked route had its real one
Date: 2026-12-01   Decided by: Quoc Khanh (2 Dec 2026)

## Context
The screens for sign-in, consent, chat, history, settings and administration were built before
their routes (#105 to #138, PBI-029). Only `GET /api/health` and `POST /api/chat` are real.
Without something answering, the screens and their flows cannot be tried or reviewed. This is a
new layer that `CODING_STANDARD.md` ("the route file only wraps and calls the module's
controller") does not allow without a decision.

## Options
1. Wait for the real routes: no new code, but no screen can be tried until the last route lands.
2. Mock in the browser (a service worker or a swapped `fetch`): leaves the server untouched, but
   cookies, status codes, redirects and permissions are never exercised, and a worker adds a
   dependency.
3. A server mock behind a setting: route files call handlers in `server/mock/`, which answer with
   the shared contracts. Real HTTP, at the price of a layer that must be removed.

## Decision
Option 3. Accepted by the Project Leader on 2 December 2026, in the approving review of PR 290.
- **Where:** `web/src/server/mock/` (handlers and in-memory data), `web/src/proxy.ts` (page
  redirects that stand in for the layout guards of #126 and the consent check of #108), and route
  files under `app/api/` that call a mock handler instead of a module controller.
  `POST /api/chat` keeps the real controller and uses the mock only while the mock chat is on.
- **Off by default and never in production:** every handler answers 404 and the proxy does
  nothing unless `MOCK_AUTH_ENABLED=true` and `NODE_ENV` is not `production`.
  `MOCK_CHAT_ENABLED=false` sends chat to the real route.
- **No secrets, no real data:** accounts come from `.env.local`; all other data is made up and
  kept in memory. It is not security and must never be treated as such.
- **Same shapes:** replies are parsed with `src/contracts/`. Those shapes are proposals until
  the owners of the endpoints agree them.

**Removal.** The pull request that builds a real route replaces that route file and deletes its
mock handler. The real page guards (#126) are the route-group layouts and the cookie check in
`proxy.ts`; while the mock is on they step aside and the mock guard in `proxy.ts` decides, because
the mock's cookie is not a Supabase session. `proxy.ts` itself stays (it refreshes the session,
turns guests away and sets the Content Security Policy); only its mock block goes. The last of
these deletes `server/mock/`, the mock block of `proxy.ts`,
the `MOCK_*` settings and this section of `ARCHITECTURE.md`. No
mock may remain when the pilot starts (PBI-035).

## Consequences
- The flows can be tried and tested end to end on a developer's machine.
- In a production build the mocked routes answer 404, so `/sign-in`, `/consent`, `/chat` and
  `/admin/*` open without working data **and without any guard**. They must not be deployed as
  protected pages before #126.
- Route files and `server/mock/` sit outside the module layers until removed. `bun run arch`
  still passes, because the mock imports no module internals.
- Backend owners will edit the same route files. They should be told before the merge.
