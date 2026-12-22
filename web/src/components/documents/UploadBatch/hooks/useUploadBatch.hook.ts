"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import {
  MAX_BATCH_FILES,
  MAX_FILE_BYTES,
  academicYearSchema,
  fileTypeOf,
  type AccessLevelDto,
} from "@/contracts/documents.dto";
import { useLoad } from "@/hooks/useLoad";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import {
  createBatch,
  listReplaceable,
  markUploaded,
  retryDocument,
  sendFile,
} from "../services/uploadBatch.service";
import { useBatchPolling } from "./useBatchPolling";

// State and event handlers of the upload screen. No JSX.

export type UploadState =
  "queued" | "refused" | "duplicate" | "uploading" | "processing" | "ready" | "failed";

export interface UploadRow {
  key: string;
  file: File;
  state: UploadState;
  /** Why it was refused, flagged or failed. */
  reason?: string;
  documentId?: string;
  supersedesId: string;
  /** Where the file goes. Null: there is nothing to send. */
  uploadUrl?: string | null;
  /** The file never arrived: Retry must send it again, not only ask for indexing. */
  transferFailed?: boolean;
}

const TRANSFER_FAILED = "The upload did not finish.";
const NOT_STARTED = "The files were sent, but indexing did not start. Choose “Try again”.";

const say = (title: string) => toast.show({ id: "upload", tone: "error", title, duration: 6000 });

/** Why a chosen file cannot be sent, or undefined. `earlier` are the rows above it. */
function refusal(file: File, earlier: UploadRow[]): string | undefined {
  if (!fileTypeOf(file.name)) return "Only PDF, DOCX, XLSX and CSV files.";
  if (file.size > MAX_FILE_BYTES) return "Larger than 20 MB.";
  if (file.size === 0) return "The file is empty.";
  const queued = earlier.filter((row) => row.state === "queued");
  if (queued.some((row) => row.file.name === file.name && row.file.size === file.size)) {
    return "Already in this list.";
  }
  if (queued.length >= MAX_BATCH_FILES) {
    return `A batch holds at most ${MAX_BATCH_FILES} files.`;
  }
  return undefined;
}

export function useUploadBatch() {
  const [rows, setRows] = useState<UploadRow[]>([]);
  // The stricter level first: a forgotten choice hides a file instead of leaking it.
  const [accessLevel, setAccessLevel] = useState<AccessLevelDto>("ebmb");
  const [academicYear, setAcademicYear] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("");
  /** What is wrong with the academic year: shown in a toast, read out on the field. */
  const [yearError, setYearError] = useState<{ message: string } | null>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  // The field in error takes the focus, so a keyboard or screen reader user lands on it.
  useEffect(() => {
    if (yearError) yearRef.current?.focus();
  }, [yearError]);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  /** How many of the files being sent have finished (arrived, failed or turned out to be copies). */
  const [transfer, setTransfer] = useState({ done: 0, total: 0 });
  /** The batch exists, but the server has not been told that its files arrived. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const busy = useRef(false);
  /** Files with a retry running: a second press does nothing. */
  const retrying = useRef(new Set<string>());
  /** Marking the batch moves every file that is on its way, so it must never overlap a transfer. */
  const resending = useRef(0);
  const unmarked = useRef(false);
  const marking = useRef(false);
  const [resendCount, setResendCount] = useState(0);
  const counter = useRef(0);
  const replaceable = useLoad(listReplaceable, "replaceable");

  const patch = (key: string, change: Partial<UploadRow>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...change } : row)));

  function add(files: File[]) {
    if (batchId || sending) return;
    setRows((all) => {
      const next = [...all];
      for (const file of files) {
        const reason = refusal(file, next);
        next.push({
          key: `file-${++counter.current}`,
          file,
          state: reason ? "refused" : "queued",
          reason,
          supersedesId: "",
        });
      }
      return next;
    });
  }

  const queued = rows.filter((row) => row.state === "queued");

  /** Tells the server the files have arrived. If it fails, the batch is kept to try again. */
  async function confirmUpload(id: string) {
    marking.current = true;
    setConfirming(true);
    try {
      await markUploaded(id);
      setRows((all) =>
        all.map((row) => (row.state === "uploading" ? { ...row, state: "processing" } : row)),
      );
      setUnconfirmed(false);
      setAnnouncement("Upload sent. Indexing has started.");
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      setUnconfirmed(true);
      setAnnouncement(NOT_STARTED);
      say(NOT_STARTED);
    } finally {
      marking.current = false;
      setConfirming(false);
    }
  }

  async function upload() {
    if (busy.current || queued.length === 0) return;
    const wrong =
      !academicYear && !effectiveDate
        ? "Enter an academic year or an effective date."
        : academicYear && !academicYearSchema.safeParse(academicYear).success
          ? "Write the academic year as 2026 or 2026-2027."
          : null;
    if (wrong) {
      // A new object each time, so pressing Upload again moves the focus again.
      setYearError({ message: wrong });
      return say(wrong);
    }
    busy.current = true;
    setSending(true);
    try {
      const created = await createBatch({
        accessLevel,
        academicYear: academicYear || undefined,
        effectiveDate: effectiveDate || undefined,
        files: queued.map((row) => ({
          name: row.file.name,
          size: row.file.size,
          supersedesId: row.supersedesId || undefined,
        })),
      });
      // Kept from here on: whatever happens next, this batch exists on the server.
      setBatchId(created.batchId);
      setTransfer({ done: 0, total: created.files.length });
      // The reply is in the order sent.
      const arrived = await Promise.all(
        created.files.map(async (result, index) => {
          const row = queued[index];
          if (!row) return false;
          const finished = () => setTransfer((now) => ({ ...now, done: now.done + 1 }));
          if (!result.documentId) {
            patch(row.key, {
              state: "duplicate",
              reason: `The same as “${result.duplicateOf}”. The first copy is kept.`,
            });
            finished();
            return false;
          }
          patch(row.key, {
            state: "uploading",
            documentId: result.documentId,
            uploadUrl: result.uploadUrl,
          });
          try {
            if (result.uploadUrl) await sendFile(result.uploadUrl, row.file);
            return true;
          } catch {
            patch(row.key, { state: "failed", reason: TRANSFER_FAILED, transferFailed: true });
            return false;
          } finally {
            finished();
          }
        }),
      );
      // Nothing arrived (all failed or all copies): there is nothing to index yet.
      if (arrived.includes(true)) await confirmUpload(created.batchId);
    } catch (error) {
      if (!leaveIfSignedOut(error)) say("We could not upload these files. Try again.");
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  const working = rows.some((row) => row.state === "processing");
  useBatchPolling(batchId, working, (status) =>
    setRows((all) =>
      all.map((row) => {
        const found = status.files.find((file) => file.documentId === row.documentId);
        // A file that never arrived keeps its own state until it is sent again.
        if (!found || found.status === "uploading" || row.transferFailed) return row;
        return { ...row, state: found.status, reason: found.error ?? undefined };
      }),
    ),
  );

  const count = (state: UploadState) => rows.filter((row) => row.state === state).length;
  const finished = batchId !== null && !working && !unconfirmed && !sending;

  async function retry(row: UploadRow) {
    // Not during the first upload, nor while the batch is being marked.
    if (busy.current || marking.current) return;
    if (!row.documentId || !batchId || retrying.current.has(row.key)) return;
    retrying.current.add(row.key);
    try {
      await sendAgain(row, batchId);
    } finally {
      retrying.current.delete(row.key);
    }
  }

  async function sendAgain(row: UploadRow, id: string) {
    if (!row.documentId) return;
    // A file that never arrived is sent again; one that arrived is only indexed again.
    if (row.transferFailed) {
      patch(row.key, { state: "uploading", reason: undefined });
      resending.current += 1;
      setResendCount(resending.current);
      try {
        if (row.uploadUrl) await sendFile(row.uploadUrl, row.file);
        patch(row.key, { transferFailed: false });
        unmarked.current = true;
      } catch {
        patch(row.key, { state: "failed", reason: TRANSFER_FAILED });
        say("We could not send this file. Try again.");
      } finally {
        resending.current -= 1;
        setResendCount(resending.current);
      }
      // The last transfer to end marks the batch, once, for every file that arrived.
      if (resending.current === 0 && unmarked.current) {
        unmarked.current = false;
        await confirmUpload(id);
      }
      return;
    }
    try {
      await retryDocument(row.documentId);
      patch(row.key, { state: "processing", reason: undefined });
    } catch (error) {
      if (!leaveIfSignedOut(error)) say("We could not retry this file. Try again.");
    }
  }

  return {
    rows,
    queuedCount: queued.length,
    counts: {
      ready: count("ready"),
      processing: count("processing"),
      failed: count("failed"),
    },
    started: batchId !== null,
    finished,
    sending,
    transfer,
    needsConfirm: unconfirmed,
    confirming,
    canRetry: !sending && !confirming,
    canConfirm: !confirming && resendCount === 0,
    confirm: () => {
      if (batchId && !marking.current && resending.current === 0) void confirmUpload(batchId);
    },
    announcement: finished
      ? `Batch finished: ${count("ready")} ready, ${count("failed")} failed.`
      : announcement,
    accessLevel,
    setAccessLevel,
    academicYear,
    setAcademicYear: (value: string) => {
      setAcademicYear(value);
      setYearError(null);
    },
    effectiveDate,
    setEffectiveDate: (value: string) => {
      setEffectiveDate(value);
      setYearError(null);
    },
    yearError: yearError?.message,
    yearRef,
    replaceable: replaceable.data?.items ?? [],
    add,
    remove: (key: string) => setRows((all) => all.filter((row) => row.key !== key)),
    replace: (key: string, supersedesId: string) => patch(key, { supersedesId }),
    upload: () => void upload(),
    retry: (row: UploadRow) => void retry(row),
    startOver() {
      setRows([]);
      setBatchId(null);
      setTransfer({ done: 0, total: 0 });
      setUnconfirmed(false);
      setAnnouncement("");
      replaceable.reload();
    },
  };
}
