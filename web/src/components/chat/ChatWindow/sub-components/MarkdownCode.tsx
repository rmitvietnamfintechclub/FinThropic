"use client";

import { Check, Copy } from "lucide-react";
import type { ReactNode } from "react";
import { useCopyCode } from "../hooks/useCopyCode.hook";

/**
 * A code block in an answer. It scrolls sideways inside its own box; the copy button sits in the
 * top-right corner outside the scrolling part, so it stays put while the code scrolls.
 */
export function MarkdownCode({ children }: { children?: ReactNode }) {
  const { codeRef, copied, copy } = useCopyCode();
  return (
    <div className="relative min-w-0">
      <pre
        ref={codeRef}
        className="max-w-full overflow-x-auto rounded-xl bg-neutral-100 p-3 pr-14 text-sm leading-6 [overflow-wrap:normal] [&>code]:bg-transparent [&>code]:p-0"
      >
        {children}
      </pre>
      <button
        type="button"
        aria-label="Copy code"
        onClick={() => void copy()}
        className="absolute top-0.5 right-0.5 inline-grid size-11 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-neutral-200 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
      >
        {copied ? (
          <Check aria-hidden className="size-4" />
        ) : (
          <Copy aria-hidden className="size-4" />
        )}
      </button>
    </div>
  );
}
