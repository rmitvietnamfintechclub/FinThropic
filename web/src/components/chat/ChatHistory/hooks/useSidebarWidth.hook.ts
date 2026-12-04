"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

// The width of the history sidebar, changed by dragging its right edge or with the arrow keys.
// Dragged well past its narrowest, it closes. Like the open or closed choice, the width lasts
// until the page is reloaded. No JSX.

/** The default width (w-72), and the narrowest it can be made. */
export const SIDEBAR_MIN = 288;
/** Wide enough for long titles, without taking over the page. */
export const SIDEBAR_MAX = 448;
const STEP = 16;
/** Let go with the edge left of this and the sidebar closes. */
export const SIDEBAR_CLOSE_BELOW = 160;

const clamp = (width: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));

export function useSidebarWidth(onClose: () => void) {
  const [width, setWidth] = useState(SIDEBAR_MIN);
  const [dragging, setDragging] = useState(false);
  /** Dragged far enough left that letting go will close the sidebar. */
  const [closing, setClosing] = useState(false);
  const start = useRef({ x: 0, width: SIDEBAR_MIN });

  // While dragging, the whole page shows the resize pointer and no text gets selected.
  useEffect(() => {
    if (!dragging) return;
    const { style } = document.body;
    const before = { cursor: style.cursor, userSelect: style.userSelect };
    style.cursor = "col-resize";
    style.userSelect = "none";
    return () => {
      style.cursor = before.cursor;
      style.userSelect = before.userSelect;
    };
  }, [dragging]);

  const stop = (event: PointerEvent<HTMLElement>, letGo: boolean) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
    setClosing(false);
    // A cancelled drag (another app took the pointer) never closes it.
    if (letGo && closing) {
      setWidth(SIDEBAR_MIN);
      onClose();
    }
  };

  return {
    width,
    dragging,
    closing,
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { x: event.clientX, width };
      setDragging(true);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const wanted = start.current.width + event.clientX - start.current.x;
      setClosing(wanted < SIDEBAR_CLOSE_BELOW);
      setWidth(clamp(wanted));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => stop(event, true),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => stop(event, false),
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const next =
        event.key === "ArrowRight"
          ? width + STEP
          : event.key === "ArrowLeft"
            ? width - STEP
            : event.key === "Home"
              ? SIDEBAR_MIN
              : event.key === "End"
                ? SIDEBAR_MAX
                : null;
      if (next === null) return;
      event.preventDefault();
      setWidth(clamp(next));
    },
    /** Back to the default width. */
    reset: () => setWidth(SIDEBAR_MIN),
  };
}
