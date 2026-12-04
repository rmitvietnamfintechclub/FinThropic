"use client";

import { Upload, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SelectField, TextField } from "@/common/ui/data/Field";
import { PageHeader } from "@/common/ui/data/parts";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { FILE_TYPES, MAX_BATCH_FILES, type AccessLevelDto } from "@/contracts/documents.dto";
import { UploadRowView } from "./sub-components/UploadRowView";
import { useUploadBatch } from "./hooks/useUploadBatch.hook";

const ACCEPT = FILE_TYPES.map((type) => `.${type}`).join(",");

// Package entry: view only. Owner: Frontend 3. PBI-021, #136, wireframe screen 8 (#211).
export function UploadBatch() {
  // The ref is taken apart from the state: refs are only handed to elements.
  const { yearRef, ...batch } = useUploadBatch();
  const [dragging, setDragging] = useState(false);
  const editable = !batch.started && !batch.sending;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Upload files"
        description={`Up to ${MAX_BATCH_FILES} PDF, DOCX, XLSX or CSV files of 20 MB each, with one access level.`}
      />

      {editable ? (
        <label
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-4 py-10 text-center has-focus-visible:ring-2 has-focus-visible:ring-ink ${dragging ? "border-ink bg-neutral-100" : "border-neutral-500 hover:bg-neutral-50"}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            batch.add(Array.from(event.dataTransfer.files));
          }}
        >
          <UploadCloud aria-hidden className="size-8" />
          <span className="font-medium">Choose files</span>
          <span className="text-sm text-ink-muted">or drop them here</span>
          <input
            type="file"
            multiple
            accept={ACCEPT}
            aria-label="Choose files"
            className="sr-only"
            onChange={(event) => {
              batch.add(Array.from(event.target.files ?? []));
              // So the same file can be chosen again after removing it.
              event.target.value = "";
            }}
          />
        </label>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Access level"
          hint={
            batch.accessLevel === "ebmb"
              ? "Only EBMB members and Admins get answers from these files."
              : "Every club member gets answers from these files."
          }
          disabled={!editable}
          value={batch.accessLevel}
          onChange={(event) => batch.setAccessLevel(event.target.value as AccessLevelDto)}
          options={[
            { value: "ebmb", label: "EBMB" },
            { value: "member", label: "Member" },
          ]}
        />
        <TextField
          label="Academic year"
          hint="For example 2026 or 2026-2027. Needed, unless a date is given."
          disabled={!editable}
          ref={yearRef}
          error={batch.yearError}
          value={batch.academicYear}
          onChange={(event) => batch.setAcademicYear(event.target.value)}
        />
        <TextField
          label="Effective date"
          type="date"
          disabled={!editable}
          value={batch.effectiveDate}
          onChange={(event) => batch.setEffectiveDate(event.target.value)}
        />
      </div>

      {batch.needsConfirm ? (
        <p role="alert" className="rounded-2xl border border-danger p-4 text-sm">
          The files were sent, but indexing has not started.
        </p>
      ) : batch.started && !batch.sending ? (
        <p className="rounded-2xl bg-brand-gold px-4 py-3 text-sm font-medium text-on-gold">
          {batch.finished ? "Batch finished. " : "Indexing. You can stay here and watch. "}
          {batch.counts.ready} ready, {batch.counts.processing} indexing, {batch.counts.failed}{" "}
          failed.
        </p>
      ) : null}
      <p role="status" className="sr-only">
        {batch.announcement}
      </p>

      {batch.rows.length > 0 ? (
        <ul aria-label="Files in this batch" className="flex flex-col gap-3">
          {batch.rows.map((row) => (
            <UploadRowView
              key={row.key}
              row={row}
              editable={editable}
              replaceable={batch.replaceable}
              canRetry={batch.canRetry}
              onRemove={() => batch.remove(row.key)}
              onReplace={(id) => batch.replace(row.key, id)}
              onRetry={() => batch.retry(row)}
            />
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {batch.needsConfirm ? (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={!batch.canConfirm}
            onClick={batch.confirm}
          >
            {batch.confirming ? "Trying again…" : "Try again"}
          </button>
        ) : batch.started && !batch.sending ? (
          <>
            <Link href="/admin/documents" className={PRIMARY_BUTTON}>
              View documents
            </Link>
            <button type="button" className={SECONDARY_BUTTON} onClick={batch.startOver}>
              Upload more files
            </button>
          </>
        ) : (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={batch.queuedCount === 0 || batch.sending}
            onClick={batch.upload}
          >
            <Upload aria-hidden className="size-4" />
            {batch.sending
              ? "Uploading…"
              : batch.queuedCount > 0
                ? `Upload ${batch.queuedCount} ${batch.queuedCount === 1 ? "file" : "files"}`
                : "Upload files"}
          </button>
        )}
      </div>
    </section>
  );
}
