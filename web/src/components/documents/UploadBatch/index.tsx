"use client";

import Link from "next/link";
import { SelectField, TextField } from "@/common/ui/data/Field";
import { PageHeader } from "@/common/ui/data/parts";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { FILE_TYPES, MAX_BATCH_FILES, type AccessLevelDto } from "@/contracts/documents.dto";
import { UploadIntake } from "./sub-components/UploadIntake";
import { UploadRowView } from "./sub-components/UploadRowView";
import { UploadSendPill } from "./sub-components/UploadSendPill";
import { useUploadBatch } from "./hooks/useUploadBatch.hook";

const ACCEPT = FILE_TYPES.map((type) => `.${type}`).join(",");

// Package entry: view only. Owner: Frontend 3. PBI-021, #136, wireframe screen 8 (#211).
export function UploadBatch() {
  // The ref is taken apart from the state: refs are only handed to elements.
  const { yearRef, ...batch } = useUploadBatch();
  const editable = !batch.started && !batch.sending;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Upload files"
        description={`Up to ${MAX_BATCH_FILES} PDF, DOCX, XLSX or CSV files of 20 MB each, with one access level.`}
      />

      {editable ? <UploadIntake accept={ACCEPT} onFiles={batch.add} /> : null}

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

      <div className="flex flex-wrap items-center gap-2">
        {batch.needsConfirm ? (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={!batch.canConfirm}
            onClick={batch.confirm}
          >
            {batch.confirming ? "Trying again…" : "Try again"}
          </button>
        ) : (
          <>
            <UploadSendPill
              queuedCount={batch.queuedCount}
              sending={batch.sending}
              started={batch.started}
              transfer={batch.transfer}
              failed={batch.rows.some((row) => row.transferFailed)}
              onUpload={batch.upload}
            />
            {batch.started && !batch.sending ? (
              <>
                <Link href="/admin/documents" className={PRIMARY_BUTTON}>
                  View documents
                </Link>
                <button type="button" className={SECONDARY_BUTTON} onClick={batch.startOver}>
                  Upload more files
                </button>
              </>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
