"use client";

import { useLiquidReveal } from "../hooks/useWelcome.hook";

/** Decoration only: it never takes pointer events and is hidden from screen readers. */
export function LiquidCanvas() {
  const ref = useLiquidReveal();
  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 z-[1] size-full"
    />
  );
}
