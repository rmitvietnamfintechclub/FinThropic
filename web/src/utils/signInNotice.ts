import { loadPage } from "./loadPage";

// A message for the sign-in page. Opening that page is a full reload, which empties everything in
// memory (the toasts too), so the reason is kept in the tab's session storage. Only a known name
// is stored, never free text.

const KEY = "finthropic-sign-in-notice";

const NOTICES = {
  sessionEnded: "Your session has ended. Sign in again.",
} as const;

export function leaveForSignIn(notice: keyof typeof NOTICES): void {
  try {
    window.sessionStorage.setItem(KEY, notice);
  } catch {
    // Storage can be blocked. The person still reaches sign-in, without the reason.
  }
  loadPage("/sign-in");
}

/** The waiting message, once: reading it removes it. */
export function takeSignInNotice(): string | null {
  try {
    const name = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return name && Object.hasOwn(NOTICES, name) ? NOTICES[name as keyof typeof NOTICES] : null;
  } catch {
    return null;
  }
}
