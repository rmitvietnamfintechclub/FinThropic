"use client";

import { useEffect, useRef } from "react";
import type { BatchStatusDto } from "@/contracts/documents.dto";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { getBatch } from "../services/uploadBatch.service";

/** How often the statuses are asked again while files are being indexed. */
export const POLL_MS = 1500;

/**
 * Asks for a batch's statuses while `active`. Leaving the page pauses it, and coming back starts
 * it again. A failed request is simply asked again.
 */
export function useBatchPolling(
  batchId: string | null,
  active: boolean,
  onStatus: (status: BatchStatusDto) => void,
) {
  const latest = useRef(onStatus);
  useEffect(() => {
    latest.current = onStatus;
  });

  useEffect(() => {
    if (!batchId || !active) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await getBatch(batchId);
        if (stale) return;
        latest.current(status);
      } catch (error) {
        if (stale || leaveIfSignedOut(error)) return;
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [batchId, active]);
}
