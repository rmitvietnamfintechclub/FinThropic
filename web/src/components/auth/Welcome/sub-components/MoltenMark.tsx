"use client";

import { useMoltenMark } from "../hooks/useMoltenMark.hook";

/**
 * The FinThropic mark in liquid gold and blue metal. How far the reader has scrolled through the
 * nearest `.fly` decides what it does: a drop grows, reaches out into the mark, turns once,
 * and the view dives into it. Nothing is drawn under reduced motion, or where `.fly` is not pinned.
 */
export function MoltenMark() {
  const ref = useMoltenMark();
  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
