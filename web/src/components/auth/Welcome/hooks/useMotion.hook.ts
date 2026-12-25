"use client";

import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { afterIntro } from "@/common/ui/brand/useReveal";

/** One switch for everything that keeps moving on the page (WCAG 2.2.2). */
export const useMotion = create<{ paused: boolean; toggle: () => void }>((set) => ({
  paused: false,
  toggle: () => set((state) => ({ paused: !state.paused })),
}));

/** True once the logo intro is over, or a first visit would miss the burst. */
export function useAfterIntro() {
  const [ready, setReady] = useState(false);
  useEffect(() => afterIntro(() => setReady(true)), []);
  return ready;
}

/** Plays a video once the logo intro is over, only while it is on screen, and never under reduced motion. */
export function useAutoplay() {
  const ref = useRef<HTMLVideoElement>(null);
  const ready = useAfterIntro();
  const paused = useMotion((state) => state.paused);
  useEffect(() => {
    const video = ref.current;
    if (!video || !ready) return;
    if (paused || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      video.pause();
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      // play() is refused in some power-saving modes: the picture underneath stays.
      if (entry.isIntersecting) video.play()?.catch(() => {});
      else video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [paused, ready]);
  return ref;
}
