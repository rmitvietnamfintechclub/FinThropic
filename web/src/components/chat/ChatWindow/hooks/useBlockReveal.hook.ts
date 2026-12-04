"use client";

import { useEffect, useMemo, useState } from "react";
import { splitMarkdownBlocks } from "../markdownStreamBlocks";

// An answer that arrives in one piece is shown a block at a time, so each block gets the same fade
// as the blocks of a streamed answer (the `.chat-markdown[data-streaming]` rule). No JSX.

/** Tests set `instant` so an answer is whole at once, as the other tests expect. */
export const reveal = { instant: false };

/** The pause between two blocks, and how long a whole answer may take to appear. */
const STEP_MIN_MS = 120;
const STEP_MAX_MS = 250;
const TOTAL_MS = 3000;

/**
 * How much of `text` to show: its blocks one after another, the first at once. With `enabled`
 * false, or with reduced motion, all of it. `from` is how much was already on screen (a streamed
 * answer), so those blocks are not revealed again.
 */
export function useBlockReveal(text: string, from: number, enabled: boolean) {
  const blocks = useMemo(() => splitMarkdownBlocks(text) ?? [text], [text]);
  // The blocks that hold what is already on screen, and at least the first one.
  const first = useMemo(() => {
    let count = 0;
    let length = 0;
    while (count < blocks.length && length < from) length += blocks[count++].length;
    return Math.min(blocks.length, Math.max(1, count));
  }, [blocks, from]);
  const reduced =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  const skip = !enabled || reduced || reveal.instant || first >= blocks.length;
  // How many blocks the timer has reached, for this text; a new text starts again at `first`.
  const [reached, setReached] = useState({ text, count: first });

  useEffect(() => {
    if (skip) return;
    const step = Math.min(STEP_MAX_MS, Math.max(STEP_MIN_MS, TOTAL_MS / (blocks.length - first)));
    let shown = first;
    const timer = setInterval(() => {
      shown += 1;
      setReached({ text, count: shown });
      if (shown >= blocks.length) clearInterval(timer);
    }, step);
    return () => clearInterval(timer);
  }, [skip, blocks, first, text]);

  // Never less than what is already on screen, even in the render before the timer starts.
  const count = reached.text === text ? reached.count : first;
  const length = skip ? blocks.length : Math.min(blocks.length, Math.max(count, first));
  return { shown: blocks.slice(0, length).join(""), typing: length < blocks.length };
}
