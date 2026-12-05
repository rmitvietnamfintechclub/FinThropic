"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";

// Copies text to the clipboard, reports the result in a toast and tells the caller for a moment
// that it worked (so a button can show a tick). One place for the clipboard rules, shared by the
// copy buttons of an answer, a code block and a table. No JSX.

/** How long `copied` stays true after a copy. */
const COPIED_MS = 2000;

export interface CopyLabels {
  /** One toast id per kind of copy, so a second click replaces the first toast. */
  id: string;
  /** The success toast, for example "Answer copied.". */
  done: string;
  /** The error toast's title. */
  failed: string;
  /** Words under the error title. */
  failedLines?: string[];
}

export function useCopyText(labels: CopyLabels) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(text: string) {
    try {
      // `navigator.clipboard` is missing on an insecure page and rejects without permission.
      if (!navigator.clipboard) throw new Error("No clipboard");
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      toast.show({ id: labels.id, tone: "success", title: labels.done, duration: 3000 });
    } catch {
      toast.show({
        id: labels.id,
        tone: "error",
        title: labels.failed,
        lines: labels.failedLines,
        duration: 6000,
      });
    }
  }

  return { copied, copy };
}
