"use client";

import { useEffect, useRef, useState } from "react";

// How far the upload pill has got, and which stage of its animation it is in. No JSX.

export type PillPhase = "carrying" | "filling" | "done" | "partial";

/** The pill never moves faster than this, so even an instant upload is seen to travel (per second). */
const MAX_RATE = 0.55;
/** How long it stays full and green before it shrinks. */
const FILL_MS = 450;

/**
 * `real` is the share of files that have finished (0 to 1) and `settled` says the sending is over.
 * While waiting, the pill creeps toward 90% on its own, so a single large file does not look stuck
 * at 0; it only reaches 100% when the files have really arrived. `problem` is a file that did not
 * transfer: then the pill ends as "partial" instead of green.
 */
export function useUploadProgress(real: number, settled: boolean, problem: boolean) {
  const [shown, setShown] = useState(0);
  // The animation only knows carrying, filling and ended. How it ended is read from the current
  // `problem` on every render, so a retry that succeeds later turns "partial" into "done".
  const [stage, setStage] = useState<"carrying" | "filling" | "ended">("carrying");
  const latest = useRef({ real, settled, problem });

  useEffect(() => {
    latest.current = { real, settled, problem };
  }, [real, settled, problem]);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const began = performance.now();
    let last = began;
    let current = 0;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const { real: done, settled: over, problem: failed } = latest.current;
      const creep = 0.9 * (1 - Math.exp(-(now - began) / 3000));
      const target = over ? 1 : Math.max(done, creep);
      current = reduced ? target : Math.min(target, current + MAX_RATE * dt);
      setShown(current);
      if (current >= 1) {
        if (failed) {
          setStage("ended");
          return;
        }
        setStage("filling");
        timer = setTimeout(() => setStage("ended"), reduced ? 0 : FILL_MS);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);

  const phase: PillPhase = stage === "ended" ? (problem ? "partial" : "done") : stage;
  return { shown, phase };
}
