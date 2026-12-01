"use client";

import { useEffect, useRef } from "react";

// Colour that rises from the bottom like water. Every element marked `data-water` inside the ref is
// cut off along a moving wave; "back" is a second, fainter wave just above the main one.

/** The surface travels this far past both edges, in %, so empty and full leave no wave showing. */
const OVERSHOOT = 6;
/** How quickly the level follows its target, in seconds (about 95% there after three of these). */
const EASE_SECONDS = 0.45;
const CALM_AMPLITUDE = 1.8;
const EXTRA_AMPLITUDE = 1.8;
const POINTS = 24;

/**
 * The area below a wavy surface, as a CSS polygon. `level` runs from 0 (empty) to 1 (full);
 * `time` is in seconds.
 */
export function waterShape(level: number, time: number, amplitude: number, back = false): string {
  if (level <= 0) return "inset(100% 0 0 0)";
  if (level >= 1) return "inset(0 0 0 0)";
  const surface = (1 - level) * (100 + 2 * OVERSHOOT) - OVERSHOOT - (back ? 1.4 : 0);
  const shift = back ? Math.PI * 0.8 : 0;
  const top = Array.from({ length: POINTS + 1 }, (_, i) => {
    const x = i / POINTS;
    // Two waves travelling in opposite directions look less mechanical than one.
    const wave =
      Math.sin(x * Math.PI * 3 + time * 2.6 + shift) * amplitude +
      Math.sin(x * Math.PI * 5.4 - time * 1.9 + shift) * amplitude * 0.45;
    return `${(x * 100).toFixed(2)}% ${(surface + wave).toFixed(2)}%`;
  });
  return `polygon(${top.join(", ")}, 100% 100%, 0% 100%)`;
}

/**
 * Raises or lowers the water towards `target`. Does nothing when `target` is undefined. With
 * reduced motion the level jumps and the surface is flat.
 */
export function useWaterFill<T extends HTMLElement>(target: number | undefined) {
  const ref = useRef<T>(null);
  // Kept between targets, so the water continues from where it is.
  const level = useRef(0);
  const clock = useRef(0);

  useEffect(() => {
    const root = ref.current;
    if (!root || target === undefined) return;
    const goal = Math.min(Math.max(target, 0), 1);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let frame = 0;
    let last = performance.now();

    const draw = (amplitude: number) => {
      root.querySelectorAll<HTMLElement>("[data-water]").forEach((element) => {
        const back = element.dataset.water === "back";
        element.style.clipPath = waterShape(level.current, clock.current, amplitude, back);
      });
    };

    const tick = (now: number) => {
      const delta = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock.current += delta;
      const gap = goal - level.current;
      level.current += gap * (1 - Math.exp(-delta / EASE_SECONDS));
      if (Math.abs(goal - level.current) < 0.002) level.current = goal;
      // Rougher while the level is moving, calmer once it has arrived.
      draw(CALM_AMPLITUDE + Math.min(Math.abs(gap) * 8, 1) * EXTRA_AMPLITUDE);
      // An empty or full logo shows no surface, so the loop can stop; part-full keeps waving.
      if (level.current === goal && (goal === 0 || goal === 1)) return;
      frame = requestAnimationFrame(tick);
    };

    if (still) {
      level.current = goal;
      draw(0);
      return;
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return ref;
}
