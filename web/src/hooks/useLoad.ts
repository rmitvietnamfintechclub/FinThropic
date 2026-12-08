"use client";

import { useEffect, useRef, useState } from "react";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";

interface Result<T> {
  key: string;
  data?: T;
  failed?: boolean;
}

/**
 * Loads data for a screen, again whenever `key` changes and on `reload`. While loading again the
 * earlier data stays, so a list does not blink. A late reply to an old key is ignored.
 */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<Result<T>>();
  const [attempt, setAttempt] = useState(0);
  const full = `${key}#${attempt}`;
  const latest = useRef(load);

  useEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    let stale = false;
    latest.current().then(
      (data) => {
        if (!stale) setResult({ key: full, data });
      },
      (error: unknown) => {
        if (!stale && !leaveIfSignedOut(error)) setResult({ key: full, failed: true });
      },
    );
    return () => {
      stale = true;
    };
  }, [full]);

  const current = result?.key === full ? result : undefined;
  return {
    data: result?.data,
    status: !current
      ? ("loading" as const)
      : current.failed
        ? ("failed" as const)
        : ("ready" as const),
    reload: () => setAttempt((n) => n + 1),
  };
}
