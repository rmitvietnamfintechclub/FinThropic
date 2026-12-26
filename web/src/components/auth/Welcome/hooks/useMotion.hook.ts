"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";

/** One switch for everything that keeps moving on the page (WCAG 2.2.2). */
export const useMotion = create<{
  paused: boolean;
  toggle: () => void;
  /** True once the logo is being drawn. Effects start in turn, as each one stalls a first visit. */
  started: boolean;
  drawn: () => void;
  /** True once the opening is over: the effects further down wait for it. */
  opened: boolean;
  open: () => void;
}>((set) => ({
  paused: false,
  toggle: () => set((state) => ({ paused: !state.paused })),
  started: false,
  // Called for every frame: only the first may wake the page.
  drawn: () => set((state) => (state.started ? state : { started: true })),
  opened: false,
  open: () => set((state) => (state.opened ? state : { started: true, opened: true })),
}));

/** Plays a video once the opening is over, only while it is on screen, and never under reduced motion. */
export function useAutoplay() {
  const ref = useRef<HTMLVideoElement>(null);
  const opened = useMotion((state) => state.opened);
  const paused = useMotion((state) => state.paused);
  useEffect(() => {
    const video = ref.current;
    if (!video || !opened) return;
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
  }, [paused, opened]);
  return ref;
}
