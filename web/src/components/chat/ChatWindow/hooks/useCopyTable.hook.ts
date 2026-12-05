"use client";

import { useRef } from "react";
import { useCopyText } from "@/common/hooks/useCopyText.hook";
import { tableRows, toCsv } from "../tableCsv";

// Copies one answer table to the clipboard as CSV. The clipboard and the toast are in the shared hook. No JSX.

export function useCopyTable() {
  const tableRef = useRef<HTMLTableElement>(null);
  const { copy } = useCopyText({
    id: "copy-table",
    done: "Table copied as CSV",
    failed: "Could not copy the table",
    failedLines: ["Your browser did not allow it. Select the table and copy it instead."],
  });

  async function copyAsCsv() {
    const table = tableRef.current;
    if (!table) return;
    await copy(toCsv(tableRows(table)));
  }

  return { tableRef, copyAsCsv };
}
