"use client";

import { useMoltenMark } from "../hooks/useMoltenMark.hook";

/**
 * The FinThropic mark in liquid gold and blue metal. A drop comes closer, reaches out into the mark
 * and turns once, by itself; scrolling through `.opening` then dives into its gold.
 */
export function MoltenMark() {
  const ref = useMoltenMark();
  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
