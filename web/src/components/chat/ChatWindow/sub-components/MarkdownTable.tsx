"use client";

import { Copy } from "lucide-react";
import type { ReactNode } from "react";
import { useCopyTable } from "../hooks/useCopyTable.hook";

/**
 * A table in an answer. It scrolls sideways inside its own box, so the page never does, and
 * "Copy as CSV" copies the cells as shown (PBI-011.5, #94).
 */
export function MarkdownTable({ children }: { children?: ReactNode }) {
  const { tableRef, copyAsCsv } = useCopyTable();
  return (
    <div className="flex min-w-0 flex-col items-end gap-1">
      <div
        role="region"
        aria-label="Table in the answer"
        tabIndex={0}
        className="scroll-cue-x w-full max-w-full overflow-x-auto rounded-xl border border-neutral-200 focus-visible:outline-2 focus-visible:outline-ink"
      >
        <table ref={tableRef} className="w-max min-w-full border-collapse text-sm leading-6">
          {children}
        </table>
      </div>
      <button
        type="button"
        onClick={() => void copyAsCsv()}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-muted hover:bg-neutral-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
      >
        <Copy aria-hidden className="size-4" />
        Copy as CSV
      </button>
    </div>
  );
}
