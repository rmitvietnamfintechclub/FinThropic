"use client";

import { Pause, Play } from "lucide-react";
import { useMotion } from "../hooks/useMotion.hook";

/** Sits at the right edge of a section that moves; `place` keeps it clear of what is shown. */
export function PauseButton({ place = "bottom-4" }: { place?: string }) {
  const { paused, toggle } = useMotion();
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={paused ? "Play the motion" : "Pause the motion"}
      className={`absolute right-4 z-20 grid size-11 cursor-pointer place-items-center rounded-full border border-white/40 bg-(--night)/85 text-white transition-colors hover:border-brand-gold hover:text-brand-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-gold motion-reduce:hidden ${place}`}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
