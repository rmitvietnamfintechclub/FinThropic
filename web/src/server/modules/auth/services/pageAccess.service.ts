import "server-only";
import { PAGE_PATHS } from "../constants/auth.constants";
import type { PageArea, Role, Session } from "../interfaces/auth.interface";

// Service: which pages a person may open (#126). The layout of each route group asks this before it
// renders anything, and redirects when the answer is a path. Pure rules, no I/O: the session comes
// from authService.getSession, which already turns a missing, invalid or deactivated session into null.
//
// This decides what the browser shows, not what data anyone gets. Every API route still checks the
// session and the role itself (withAuth, withRole), so a page that slips through still loads nothing.

/** The page a signed-in person starts on: Admins on the admin area, everyone else on the chat. */
export function homeFor(role: Role): string {
  return role === "admin" ? PAGE_PATHS.admin : PAGE_PATHS.chat;
}

/**
 * Where a page request in `area` goes instead, or null to show the page.
 *
 * | area    | no session | not accepted yet | member, ebmb | admin  |
 * | ------- | ---------- | ---------------- | ------------ | ------ |
 * | guest   | shown      | /consent         | /chat        | /admin |
 * | consent | /sign-in   | shown            | /chat        | /admin |
 * | member  | /sign-in   | /consent         | shown        | shown  |
 * | admin   | /sign-in   | /consent         | /chat        | shown  |
 *
 * "Not accepted yet" is anyone signed in who has not accepted the privacy notice (#108), Admins
 * included: the notice shows first, and once accepted it is not shown again. A missing consent time
 * counts as not accepted. An Admin may open the chat: POST /api/chat allows Admins. A Member who
 * opens the admin area goes back to the chat rather than to an error page: there is no "no access"
 * screen yet.
 */
export function pageRedirect(
  area: PageArea,
  session: Pick<Session, "role" | "consentAt"> | null,
): string | null {
  // Every row sends someone who has not accepted straight to the notice, so nobody is redirected
  // twice (pageAccess.service.test.ts checks there is never a second hop).
  const accepted = Boolean(session?.consentAt);
  switch (area) {
    case "guest":
      // Already signed in: the sign-in form has nothing to offer.
      if (!session) return null;
      return accepted ? homeFor(session.role) : PAGE_PATHS.consent;
    case "consent":
      if (!session) return PAGE_PATHS.signIn;
      return accepted ? homeFor(session.role) : null;
    case "member":
      if (!session) return PAGE_PATHS.signIn;
      return accepted ? null : PAGE_PATHS.consent;
    case "admin":
      if (!session) return PAGE_PATHS.signIn;
      if (!accepted) return PAGE_PATHS.consent;
      return session.role === "admin" ? null : PAGE_PATHS.chat;
    default: {
      // A new area must get its own rule here: the type check fails until it does.
      const unknownArea: never = area;
      throw new Error(`no page rule for area ${String(unknownArea)}`);
    }
  }
}
