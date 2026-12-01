import "server-only";
import { isDeactivated } from "./adminStore";
import { mockEnabled } from "./config";
import { consentedEmails, sessionAccount } from "./session";

// Where the mock sends a page request. It stands in for the layouts of #126 and the consent check
// of #108, so the flow can be clicked through.

/** The path to redirect to, or null to show the page. Does nothing when the mock is off. */
export function mockRedirect(pathname: string, cookieHeader: string | null): string | null {
  if (!mockEnabled()) return null;
  const account = sessionAccount(cookieHeader);
  if (!account || isDeactivated(account.email)) return "/sign-in";
  const consented = consentedEmails(cookieHeader).includes(account.email);
  if (pathname === "/consent") {
    // Already accepted: the notice is not shown again.
    return consented ? (account.role === "admin" ? "/admin" : "/chat") : null;
  }
  if (!consented) return "/consent";
  // The "no access" screen is not built yet, so a member is sent back to the chat.
  if (pathname.startsWith("/admin") && account.role !== "admin") return "/chat";
  return null;
}
