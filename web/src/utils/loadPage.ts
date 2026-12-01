/**
 * Opens a page with a fresh request to the server, replacing the current history entry. Use it
 * when who is signed in, or what they may open, has just changed: the router can reuse a redirect
 * it saw before (for example /chat to /consent) without asking the server again.
 */
export function loadPage(path: string): void {
  window.location.replace(path);
}
