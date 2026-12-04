"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";

// Copies the text of one code block in an answer and reports the result in a toast. No JSX.

const TOAST_ID = "copy-code";
/** How long the button shows a tick after a copy. */
const COPIED_MS = 2000;

export function useCopyCode() {
  const codeRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const text = (codeRef.current?.textContent ?? "").replace(/\n$/, "");
    try {
      // `navigator.clipboard` is missing on an insecure page and rejects without permission.
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      toast.show({ id: TOAST_ID, tone: "success", title: "Code copied.", duration: 3000 });
    } catch {
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: "Could not copy the code",
        lines: ["Your browser did not allow it. Select the code and copy it instead."],
        duration: 6000,
      });
    }
  }

  return { codeRef, copied, copy };
}
