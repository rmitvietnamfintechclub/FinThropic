"use client";

import { useEffect, useState } from "react";

/** A pause this long after typing counts as having finished a field. */
export const FINISHED_AFTER_MS = 700;

/**
 * Has the person finished a field? Only once its value is acceptable, and then after a short pause
 * or on leaving it, so the first character does not count as "finished".
 */
export function useFinished(value: string, valid: boolean) {
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (!valid) return;
    const timer = window.setTimeout(() => setFinished(true), FINISHED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [value, valid]);

  return {
    done: valid && finished,
    /** Call on leaving the field, or when the form is sent. */
    finish: () => setFinished(true),
    /** Call when the value stops being acceptable, so the next one has to be finished again. */
    reset: () => setFinished(false),
  };
}
