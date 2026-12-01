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
  getBatch,
  listReplaceable,
  markUploaded,
  retryDocument,
  sendFile,
} from "./uploadBatch.service";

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
}

/** How often the statuses are asked again while files are being indexed. */
export const POLL_MS = 1500;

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
  const [invalid, setInvalid] = useState<"year" | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const busy = useRef(false);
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

  async function upload() {
    if (busy.current || queued.length === 0) return;
    if (!academicYear && !effectiveDate) {
      setInvalid("year");
      return say("Enter an academic year or an effective date.");
    }
    if (academicYear && !academicYearSchema.safeParse(academicYear).success) {
      setInvalid("year");
      return say("Write the academic year as 2026 or 2026-2027.");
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
      // The reply is in the order sent.
      await Promise.all(
        created.files.map(async (result, index) => {
          const row = queued[index];
          if (!row) return;
          if (!result.documentId) {
            patch(row.key, {
              state: "duplicate",
              reason: `The same as “${result.duplicateOf}”. The first copy is kept.`,
            });
            return;
          }
          patch(row.key, { state: "uploading", documentId: result.documentId });
          try {
            if (result.uploadUrl) await sendFile(result.uploadUrl, row.file);
          } catch {
            patch(row.key, { state: "failed", reason: "The upload did not finish." });
          }
        }),
      );
      await markUploaded(created.batchId);
      setRows((all) =>
        all.map((row) => (row.state === "uploading" ? { ...row, state: "processing" } : row)),
      );
      setBatchId(created.batchId);
      setAnnouncement("Upload sent. Indexing has started.");
    } catch (error) {
      if (!leaveIfSignedOut(error)) say("We could not upload these files. Try again.");
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  // Watch the statuses while any file is still being indexed. Leaving the page pauses it, and
  // coming back starts it again.
  const working = rows.some((row) => row.state === "processing");
  useEffect(() => {
    if (!batchId || !working) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await getBatch(batchId);
        if (stale) return;
        setRows((all) =>
          all.map((row) => {
            const found = status.files.find((file) => file.documentId === row.documentId);
            if (!found || found.status === "uploading") return row;
            return { ...row, state: found.status, reason: found.error ?? undefined };
          }),
        );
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
  }, [batchId, working]);

  const count = (state: UploadState) => rows.filter((row) => row.state === state).length;
  const finished = batchId !== null && !working;

  async function retry(row: UploadRow) {
    if (!row.documentId) return;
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
    announcement: finished
      ? `Batch finished: ${count("ready")} ready, ${count("failed")} failed.`
      : announcement,
    accessLevel,
    setAccessLevel,
    academicYear,
    setAcademicYear: (value: string) => {
      setAcademicYear(value);
      setInvalid(null);
    },
    effectiveDate,
    setEffectiveDate: (value: string) => {
      setEffectiveDate(value);
      setInvalid(null);
    },
    invalid,
    replaceable: replaceable.data?.items ?? [],
    add,
    remove: (key: string) => setRows((all) => all.filter((row) => row.key !== key)),
    replace: (key: string, supersedesId: string) => patch(key, { supersedesId }),
    upload: () => void upload(),
    retry: (row: UploadRow) => void retry(row),
    startOver() {
      setRows([]);
      setBatchId(null);
      setAnnouncement("");
      replaceable.reload();
    },
  };
}
