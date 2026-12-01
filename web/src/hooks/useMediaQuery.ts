"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches. False on the server and before hydration. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** From this width, panels sit beside the chat; below it they lie over it (#210). */
export const WIDE_SCREEN = "(min-width: 1024px)";
