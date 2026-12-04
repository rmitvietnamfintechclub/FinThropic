"use client";

import { useLayoutEffect, useRef, useState } from "react";

// Where the gold marker behind the open row sits in a sidebar list (chat history, admin menu).
// No JSX.

export type MarkerBox = {
  top: number;
  height: number;
  /** False when the marker first appears, so it does not slide in from the top. */
  slide: boolean;
};

/**
 * Measures the row marked `data-active` inside the list, again when the open row, the rows or the
 * list's size change.
 */
export function useActiveMarker(activeId: string | null, rows: unknown) {
  const list = useRef<HTMLUListElement>(null);
  const [box, setBox] = useState<MarkerBox | null>(null);

  useLayoutEffect(() => {
    const element = list.current;
    const measure = () => {
      const row = element?.querySelector<HTMLElement>("[data-active]");
      setBox((previous) => {
        if (!row) return null;
        const next = { top: row.offsetTop, height: row.offsetHeight };
        if (previous && previous.top === next.top && previous.height === next.height)
          return previous;
        return { ...next, slide: previous !== null };
      });
    };
    measure();
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [activeId, rows]);

  return { list, box };
}
