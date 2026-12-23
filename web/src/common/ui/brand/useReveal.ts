"use client";

import { useEffect, useRef } from "react";

/** Calls `onReady` once the logo intro (common/ui/IntroSplash) has finished or was skipped. */
export function afterIntro(onReady: () => void): () => void {
  const playing = () =>
    document.documentElement.dataset.intro === "play" &&
    document.querySelector('[data-testid="intro-splash"][data-phase="on"]') !== null;
  if (!playing()) {
    onReady();
    return () => {};
  }
  const observer = new MutationObserver(() => {
    if (playing()) return;
    observer.disconnect();
    onReady();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  return () => observer.disconnect();
}

/** Sets `data-shown` once the element scrolls into view; the CSS module does the motion. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let observer: IntersectionObserver | undefined;
    const stopWaiting = afterIntro(() => {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        element.dataset.shown = "true";
        observer?.disconnect();
      });
      observer.observe(element);
    });
    return () => {
      stopWaiting();
      observer?.disconnect();
    };
  }, []);
  return ref;
}
