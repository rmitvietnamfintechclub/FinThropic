"use client";

import { useRef } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { tableRows, toCsv } from "../tableCsv";

// Copies one answer table to the clipboard as CSV and reports the result in a toast. No JSX.

const TOAST_ID = "copy-table";

export function useCopyTable() {
  const tableRef = useRef<HTMLTableElement>(null);

  async function copyAsCsv() {
    const table = tableRef.current;
    if (!table) return;
    try {
      // `navigator.clipboard` is missing on an insecure page and rejects without permission.
      await navigator.clipboard.writeText(toCsv(tableRows(table)));
      toast.show({ id: TOAST_ID, tone: "success", title: "Table copied as CSV", duration: 4000 });
    } catch {
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: "Could not copy the table",
        lines: ["Your browser did not allow it. Select the table and copy it instead."],
        duration: 6000,
      });
    }
  }

  return { tableRef, copyAsCsv };
}
