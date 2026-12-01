"use client";

// Adapted from React Bits "Thought Line" (https://reactbits.dev), MIT + Commons Clause, see
// THIRD_PARTY_NOTICES.md. Kept: the pulsing sparkle, the shimmer across the label, the running
// timer, and the cross-fade to a quieter "done" line. Removed: the list of thinking steps (the
// server does not report any, and invented ones would mislead), and the motion and icon packages.

import { Sparkles } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import "./thought-line.css";

const format = (seconds: number) =>
  seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(1)}s`;

export interface ThoughtLineProps {
  /** Shown, and announced, while working. */
  label: string;
  /** Shown before the time once the work is done. */
  doneLabel: string;
  working: boolean;
  /** When the work started (Date.now()), so the timer survives a re-mount. */
  startedAt?: number;
  /** How long it took, once done. */
  seconds?: number;
}

export default function ThoughtLine({
  label,
  doneLabel,
  working,
  startedAt,
  seconds = 0,
}: ThoughtLineProps) {
  const timerRef = useRef<HTMLSpanElement>(null);

  // The timer writes to the element, so ten ticks a second do not re-render the chat.
  useLayoutEffect(() => {
    const element = timerRef.current;
    if (!element) return;
    if (!working) {
      element.textContent = format(seconds);
      return;
    }
    const from = startedAt ?? Date.now();
    const paint = () => (element.textContent = format((Date.now() - from) / 1000));
    paint();
    const timer = setInterval(paint, 100);
    return () => clearInterval(timer);
  }, [working, startedAt, seconds]);

  return (
    <p
      className="thought-line inline-flex items-center gap-1.5 text-sm font-medium text-ink"
      data-working={working ? "" : undefined}
    >
      <Sparkles aria-hidden className="thought-line-glyph size-4" />
      <span className="thought-line-label">{working ? label : doneLabel}</span>
      {/* Not read out: a screen reader would hear every tick. */}
      <span ref={timerRef} aria-hidden="true" className="thought-line-time tabular-nums" />
    </p>
  );
}
