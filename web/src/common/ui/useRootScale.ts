"use client";

import { useSyncExternalStore } from "react";

// For the few sizes that are numbers in JavaScript and not rem in CSS: multiply them by this so
// they grow with the rest of the page (globals.css, --root-size). No JSX.

/** How much bigger than 16 px the root font is now. */
export function rootScale(): number {
  const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return size > 0 ? size / 16 : 1;
}

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  // The "large text" setting changes the root size without a resize.
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-text-size"] });
  return () => {
    window.removeEventListener("resize", onChange);
    observer.disconnect();
  };
}

export const useRootScale = () => useSyncExternalStore(subscribe, rootScale, () => 1);
