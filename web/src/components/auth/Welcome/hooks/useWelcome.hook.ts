"use client";

import { useEffect } from "react";

// State and effects of the welcome package. No JSX.

/**
 * The welcome page lives at "/" only: it has no in-page links, and a "#..." left over from an old
 * bookmark or tab is dropped from the address without adding a history entry.
 */
export function useCleanAddress() {
  useEffect(() => {
    const clean = () => {
      const { pathname, search, hash, href } = window.location;
      if (hash || href.endsWith("#")) {
        window.history.replaceState(window.history.state, "", pathname + search);
      }
    };
    clean();
    window.addEventListener("hashchange", clean);
    return () => window.removeEventListener("hashchange", clean);
  }, []);
}
