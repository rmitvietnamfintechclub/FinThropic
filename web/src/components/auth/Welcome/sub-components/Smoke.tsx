"use client";

import SplashCursor from "@/common/ui/SplashCursor";
import { useAfterIntro, useMotion } from "../hooks/useMotion.hook";

const COLORS = ["#ffc23d", "#2f4bff", "#5b78ff"];

/** Glowing gold and blue smoke that follows the mouse over the whole page. */
export function Smoke() {
  const ready = useAfterIntro();
  const paused = useMotion((state) => state.paused);
  // Under a finger it is a round blob, not a trail.
  if (!ready || paused || !window.matchMedia?.("(hover: hover)").matches) return null;
  return (
    <SplashCursor
      colors={COLORS}
      rainbow={false}
      intensity={1.8}
      size={1.3}
      trail={0.6}
      quality="medium"
      clickSplash={false}
      intro={false}
      zIndex={15}
      // Only adds light: it glows on navy and disappears on white.
      style={{ mixBlendMode: "screen" }}
    />
  );
}
