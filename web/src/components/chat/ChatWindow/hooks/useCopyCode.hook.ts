"use client";

import { useRef } from "react";
import { useCopyText } from "@/common/hooks/useCopyText.hook";

// Copies the text of one code block in an answer. The clipboard and toast rules are in
// `useCopyText`. No JSX.

export function useCopyCode() {
  const codeRef = useRef<HTMLPreElement>(null);
  const { copied, copy: copyText } = useCopyText({
    id: "copy-code",
    done: "Code copied.",
    failed: "Could not copy the code",
    failedLines: ["Your browser did not allow it. Select the code and copy it instead."],
  });

  function copy() {
    return copyText((codeRef.current?.textContent ?? "").replace(/\n$/, ""));
  }

  return { codeRef, copied, copy };
}
