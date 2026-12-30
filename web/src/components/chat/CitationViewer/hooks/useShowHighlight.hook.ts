"use client";

import { useLayoutEffect, useRef } from "react";

/** The part of the panel left above the passage, so the reader sees what comes before it. */
const ROOM_ABOVE = 0.2;

/**
 * Scrolls the source panel to the highlighted passage when a source opens (#409); a passage that is
 * already in view stays where it is. Only the panel moves: scrollIntoView would also move whatever
 * lies around it, such as the chat or the drawer that is still sliding in.
 */
export function useShowHighlight() {
  const text = useRef<HTMLQuoteElement>(null);

  useLayoutEffect(() => {
    const marks = text.current?.querySelectorAll("mark");
    const panel = text.current?.closest("[data-source-panel]");
    if (!marks?.length || !panel) return;
    const view = panel.getBoundingClientRect();
    const { top } = marks[0].getBoundingClientRect();
    const { bottom } = marks[marks.length - 1].getBoundingClientRect();
    if (top >= view.top && bottom <= view.bottom) return;
    panel.scrollTop += top - view.top - view.height * ROOM_ABOVE;
  }, []);

  return text;
}
