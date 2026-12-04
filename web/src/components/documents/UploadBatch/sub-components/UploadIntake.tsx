"use client";

import { FileText, UploadCloud } from "lucide-react";
import { useState, type CSSProperties } from "react";
import "./upload-pill.css";

/**
 * The place to drop or choose files, as a pill. When files are dragged over it, it reaches up; when
 * they are dropped or chosen, they drop into it and it gulps. Takes real files, by drop or click.
 */
export function UploadIntake({
  accept,
  onFiles,
}: {
  accept: string;
  onFiles: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  // A new id plays the swallow again for the next files.
  const [swallow, setSwallow] = useState({ id: 0, count: 0 });

  function take(files: File[]) {
    if (files.length === 0) return;
    onFiles(files);
    setSwallow((now) => ({ id: now.id + 1, count: Math.min(files.length, 3) }));
  }

  return (
    <label
      className="up-intake"
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        // Moving over a child of the pill is not leaving it.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        take(Array.from(event.dataTransfer.files));
      }}
    >
      <span key={swallow.id} className={`up-intake__body${swallow.id > 0 ? " up-gulp" : ""}`}>
        <UploadCloud aria-hidden className="up-intake__icon size-8" />
        <span className="font-medium">Choose files</span>
        <span className="text-sm text-ink-muted">or drop them here</span>
      </span>
      {swallow.id > 0 ? (
        <span key={`ghosts-${swallow.id}`} aria-hidden className="up-ghosts">
          {Array.from({ length: swallow.count }, (_, index) => (
            <span
              key={index}
              className="up-ghost"
              style={{ "--d": `${index * 90}ms` } as CSSProperties}
            >
              <FileText className="size-4" />
            </span>
          ))}
        </span>
      ) : null}
      <input
        type="file"
        multiple
        accept={accept}
        aria-label="Choose files"
        className="sr-only"
        onChange={(event) => {
          take(Array.from(event.target.files ?? []));
          // So the same file can be chosen again after removing it.
          event.target.value = "";
        }}
      />
    </label>
  );
}
