"use client";

import { Check, CircleAlert, FileText, Upload } from "lucide-react";
import type { CSSProperties } from "react";
import { useUploadProgress } from "../hooks/useUploadProgress.hook";
import "./upload-pill.css";

/** Where the few bubbles start, how big they are and how far they drift when it says "Uploaded". */
const BUBBLES = [
  { x: "18%", s: "0.5rem", d: "0ms", dx: "-0.6rem" },
  { x: "30%", s: "0.35rem", d: "120ms", dx: "0.4rem" },
  { x: "44%", s: "0.6rem", d: "40ms", dx: "-0.3rem" },
  { x: "56%", s: "0.4rem", d: "200ms", dx: "0.5rem" },
  { x: "68%", s: "0.55rem", d: "80ms", dx: "-0.4rem" },
  { x: "80%", s: "0.35rem", d: "160ms", dx: "0.6rem" },
];

function Carrying({
  real,
  settled,
  problem,
}: {
  real: number;
  settled: boolean;
  problem: boolean;
}) {
  const { shown, phase } = useUploadProgress(real, settled, problem);
  return (
    <div
      className="up-send"
      data-phase={phase}
      aria-busy={phase === "carrying"}
      style={{ "--p": shown } as CSSProperties}
    >
      <span aria-hidden className="up-send__clip">
        <span className="up-send__fill" />
      </span>
      <span aria-hidden className="up-send__file">
        <FileText className="size-4" />
      </span>
      <span className="up-send__label">
        {phase === "done" ? (
          <>
            <Check aria-hidden className="up-send__check size-4" />
            Uploaded
          </>
        ) : phase === "partial" ? (
          <>
            <CircleAlert aria-hidden className="size-4" />
            Sent with errors
          </>
        ) : (
          `Uploading ${Math.round(shown * 100)}%`
        )}
      </span>
      {phase === "done" ? (
        <span aria-hidden className="up-bubbles">
          {BUBBLES.map((bubble) => (
            <span
              key={bubble.x}
              className="up-bubble"
              style={
                {
                  "--x": bubble.x,
                  "--s": bubble.s,
                  "--d": bubble.d,
                  "--dx": bubble.dx,
                } as CSSProperties
              }
            />
          ))}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The upload button, as a pill. Before sending it is the usual button. Once sending starts it
 * carries a file along with the progress, fills green when the files have arrived, and shrinks to
 * "Uploaded" with a few bubbles.
 */
export function UploadSendPill({
  queuedCount,
  sending,
  started,
  transfer,
  failed,
  onUpload,
}: {
  queuedCount: number;
  sending: boolean;
  started: boolean;
  transfer: { done: number; total: number };
  /** A file did not transfer. */
  failed: boolean;
  onUpload: () => void;
}) {
  if (sending || started) {
    return (
      <Carrying
        real={transfer.total > 0 ? transfer.done / transfer.total : 0}
        settled={!sending}
        problem={failed}
      />
    );
  }
  return (
    <button
      type="button"
      className="up-send"
      data-phase="idle"
      disabled={queuedCount === 0}
      onClick={onUpload}
    >
      <Upload aria-hidden className="size-4" />
      {queuedCount > 0
        ? `Upload ${queuedCount} ${queuedCount === 1 ? "file" : "files"}`
        : "Upload files"}
    </button>
  );
}
