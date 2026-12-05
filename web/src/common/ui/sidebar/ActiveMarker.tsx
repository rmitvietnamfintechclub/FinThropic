import type { MarkerBox } from "./useActiveMarker";

/** Duration and easing of the sidebar's motion: 200 ms (THEME.md), none with reduced motion. */
export const SIDEBAR_MOTION = "duration-200 ease-out motion-reduce:transition-none";

/**
 * The look of one row in a sidebar list. The open row sits on the gold marker (or on gold itself
 * until the marker is measured); while one is open the others fade back, and come back to full
 * ink on hover or focus. Add `transition-[color,background-color,opacity]` and the layout classes.
 */
export function sidebarRowTone(active: boolean, dim: boolean): string {
  if (active) return `text-on-gold ${dim ? "" : "bg-brand-gold"}`;
  return dim
    ? "text-ink-muted opacity-80 hover:bg-neutral-100 hover:text-ink hover:opacity-100 focus-within:text-ink focus-within:opacity-100"
    : "text-ink hover:bg-neutral-100";
}

/** The gold surface behind the open row. It slides to the next one when that changes. */
export function ActiveMarker({ box }: { box: MarkerBox }) {
  return (
    <li
      aria-hidden
      data-marker
      className={`pointer-events-none absolute inset-x-0 top-0 rounded-xl bg-brand-gold ${box.slide ? `transition-[transform,height] ${SIDEBAR_MOTION}` : ""}`}
      style={{ height: box.height, transform: `translateY(${box.top}px)` }}
    />
  );
}
