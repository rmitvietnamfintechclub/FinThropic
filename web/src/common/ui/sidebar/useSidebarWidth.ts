"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { rootScale } from "../useRootScale";

// The width of the history sidebar, changed by dragging its right edge or with the arrow keys.
// Dragged well past its narrowest, it closes. Like the open or closed choice, the width lasts
// until the page is reloaded. Widths are counted at a 16 px root and drawn in rem, so the
// sidebar grows with the screen. No JSX.

const STEP = 16;
/** Let go with the edge this far left of the narrowest width and the sidebar closes. */
const CLOSE_MARGIN = 128;

export interface SidebarLimits {
  /** The default width, and the narrowest it can be made. */
  min: number;
  /** Wide enough for the longest text, without taking over the page. */
  max: number;
}

export function useSidebarWidth(onClose: () => void, { min, max }: SidebarLimits) {
  const clamp = (width: number) => Math.min(max, Math.max(min, Math.round(width)));
  const [width, setWidth] = useState(min);
  const [dragging, setDragging] = useState(false);
  /** Dragged far enough left that letting go will close the sidebar. */
  const [closing, setClosing] = useState(false);
  const start = useRef({ x: 0, width: min });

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
      setWidth(min);
      onClose();
    }
  };

  return {
    width,
    min,
    max,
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
      // The pointer moves in screen pixels, the width is counted at a 16 px root.
      const moved = (event.clientX - start.current.x) / rootScale();
      const wanted = start.current.width + moved;
      setClosing(wanted < min - CLOSE_MARGIN);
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
              ? min
              : event.key === "End"
                ? max
                : null;
      if (next === null) return;
      event.preventDefault();
      setWidth(clamp(next));
    },
    /** Back to the default width. */
    reset: () => setWidth(min),
  };
}
