# 0032 Content Security Policy with a per-request nonce

Status: accepted
Date: 2026-12-04   Decided by: Frontend 3 (Hoang Minh); accepted by the Project Leader on 2026-12-05

## Context
ADR 0010 left the Content Security Policy for PBI-011 (#92). The policy must block injected
scripts (answers render Markdown from documents) without breaking Next.js, shadcn/Base UI and the
React Bits components. Next.js adds a nonce to its own scripts when the request carries a policy
with one, but only while rendering for a request. The app runs with `cacheComponents`, so pages
were prerendered into static shells that cannot carry a per-request nonce; with `'strict-dynamic'`
a script without the nonce does not run. React also renders `style` props as `style="..."`
attributes in the server HTML (the landing hero alone has 46), and a nonce cannot cover an
attribute.

## Options
1. **Nonce with `'strict-dynamic'`, strict `style-src` everywhere.** Strongest. On a production
   build every page logged "Applying inline style violates ... style-src" (8 messages on `/`,
   1 on `/chat` and most admin pages) and the hero lost its glass and gradient styles.
   Removing every `style` prop means rewriting the motion components.
2. **Nonce for scripts and style elements, `'unsafe-inline'` for style attributes only**
   (`style-src-elem 'self' 'nonce-…'`, `style-src-attr 'unsafe-inline'`). Zero violations on every
   page. An attribute cannot run script, and `img-src 'self' data:` still limits any `url()`.
3. **`'unsafe-inline'` for all styles** (`style-src 'self' 'unsafe-inline'`). Also zero
   violations, but injected `<style>` elements would be allowed too.
4. **Report-only first.** Shows the same violations without blocking, but there is no endpoint to
   collect reports, and option 2 already has zero violations, so a report-only period would
   only delay enforcement.

## Decision
Option 2, enforced. `web/src/proxy.ts` makes a fresh nonce per page request and sets
`Content-Security-Policy` built by `web/src/server/security/csp.ts`:
`default-src 'self'; script-src 'self' 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'nonce-<n>';
style-src-elem 'self' 'nonce-<n>'; style-src-attr 'unsafe-inline'; img-src 'self' data:;
font-src 'self'; media-src 'self'; connect-src 'self' <Supabase origin>; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. Development adds `'unsafe-eval'` to
`script-src`, as the Next.js guide requires for React's debugging.

- Every page renders per request: the root layout reads the nonce with `headers()` and sets
  `export const instant = false`, which lets it do so outside `<Suspense>`. The two scripts that
  must run before the first paint (`public/brand/intro-gate.js`, `appearance-gate.js`) carry the
  nonce.
- API routes answer JSON only and get a fixed `default-src 'none'; frame-ancestors 'none'` from
  `next.config.ts`. The proxy does run on them, because it also refreshes the session cookie (#107),
  but it makes no nonce and sets no policy there; it skips build output and public files.
- The proxy is `async` and has three jobs: refresh the session cookie, then (pages only) set the
  nonce and policy, then the mock guard. The refreshed cookies are written onto the request before
  its headers are copied, so a page renders with the new session, not the expired one.
- The proxy also holds the temporary mock guard of ADR 0020. The guards PR (#126) deletes only that
  block, not the file.

## Consequences
- No static shells or CDN caching of pages; each page is rendered on request. The pages are small
  and most are behind sign-in, so this is accepted. Revisit if Next.js supports nonces in static
  shells, or with the experimental hash-based Subresource Integrity mode.
- A new inline `<script>` or `<style>` needs the nonce from `headers().get("x-nonce")`. A new third
  party origin (scripts, images, API calls) must be added to the policy.
- Style attributes stay allowed; moving the hero styles into CSS classes would let us drop
  `style-src-attr 'unsafe-inline'` later.
