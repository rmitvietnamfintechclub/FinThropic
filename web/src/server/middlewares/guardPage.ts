import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { mockEnabled } from "@/server/mock/config";
import { type AuthService, authService, type PageArea, pageRedirect } from "@/server/modules/auth";

// The page guard of each route group (#126). Owner: Backend 1 (PBI-042, PBI-015).
// A layout awaits it before it returns anything, so a page is never sent to someone who may not see
// it: redirect() throws, and the layout's children are never returned.
//
// The session is the same one the API routes use (the cookie is checked with Supabase Auth and the
// profile must be active), read from the page request's headers. The proxy has already refreshed
// the cookie by then.
//
// It decides what the browser shows, not what data anyone gets. Next.js does not run a layout again
// when someone moves between two pages under it, so a person deactivated mid-visit can still open
// another page's shell. Every API route checks the session itself (withAuth, withRole), so that
// page loads no data.

/** Built from an auth service and a mock switch, so tests can pass fakes. Layouts use guardPage. */
export function createGuardPage(
  auth: Pick<AuthService, "getSession">,
  isMockOn: () => boolean = mockEnabled,
) {
  return async function guardPage(area: PageArea): Promise<void> {
    // Read the request first. Until a layout reads it, next build treats the page as one it can
    // prerender, so anything before this line runs at build time, where there are no secrets and
    // the env check in isMockOn() throws.
    const requestHeaders = await headers();

    // TEMPORARY (ADR 0020): the mock signs people in with its own cookie, not a Supabase
    // session, so while it is on, the mock guard in proxy.ts decides instead. It is never on in a
    // production build.
    if (isMockOn()) return;

    const session = await auth.getSession({ headers: requestHeaders });
    const target = pageRedirect(area, session);
    if (target) redirect(target);
  };
}

export const guardPage = createGuardPage(authService);
