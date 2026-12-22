"use client";

import { ArrowLeft, CircleAlert, CircleCheck, FileUp, UserCheck } from "lucide-react";
import Link from "next/link";
import { DataTable } from "@/common/ui/data/DataTable";
import { Badge, PageHeader } from "@/common/ui/data/parts";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import type { RosterRowDto } from "@/contracts/accounts.dto";
import { useRosterImport } from "./hooks/useRosterImport.hook";

const STATES = {
  new: { name: "New", icon: CircleCheck, tone: "gold" },
  existing: { name: "Existing", icon: UserCheck, tone: "plain" },
  invalid: { name: "Invalid", icon: CircleAlert, tone: "danger" },
} as const;

function Rows({ label, rows }: { label: string; rows: RosterRowDto[] }) {
  return (
    <DataTable
      label={label}
      rows={rows}
      rowKey={(row) => String(row.line)}
      columns={[
        { header: "Line", primary: true, cell: (row) => `Line ${row.line}` },
        { header: "Name", cell: (row) => row.name || "(empty)" },
        { header: "Email", cell: (row) => row.email || "(empty)" },
        { header: "Role", cell: (row) => row.role || "(empty)" },
        {
          header: "Result",
          cell: (row) => {
            const { name, icon, tone } = STATES[row.state];
            return (
              <div className="flex flex-col items-start gap-1 max-md:items-end">
                <Badge icon={icon} tone={tone}>
                  {name}
                </Badge>
                {row.reason ? <span className="text-xs text-danger">{row.reason}</span> : null}
              </div>
            );
          },
        },
      ]}
    />
  );
}

function Count({ number, label }: { number: number; label: string }) {
  return (
    <div className="flex flex-col rounded-2xl border border-neutral-200 px-4 py-3">
      {/* A term comes before its value; the number is shown on top. */}
      <dt className="order-2 text-sm text-ink-muted">{label}</dt>
      <dd className="order-1 text-2xl font-semibold tabular-nums">{number}</dd>
    </div>
  );
}

// Package entry: view only. Owner: Frontend 3. PBI-031, wireframe screen 12 (#211).
export function RosterImport() {
  const roster = useRosterImport();
  const { step } = roster;
  const of = (rows: RosterRowDto[], state: RosterRowDto["state"]) =>
    rows.filter((row) => row.state === state).length;

  return (
    <section className="flex flex-col gap-5">
      <Link
        href="/admin/accounts"
        transitionTypes={["nav-back"]}
        className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium underline underline-offset-4"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Back to accounts
      </Link>
      <PageHeader
        title="Import roster"
        description="Create a semester's accounts from one file. You see a preview before anything is saved."
      />

      {step.name === "choose" ? (
        <div className="flex flex-col gap-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-neutral-500 px-4 py-10 text-center hover:bg-neutral-50 has-focus-visible:ring-2 has-focus-visible:ring-ink">
            <FileUp aria-hidden className="size-8" />
            <span className="font-medium">{roster.busy ? "Reading…" : "Choose a CSV file"}</span>
            <input
              type="file"
              accept=".csv"
              aria-label="Choose a CSV file"
              className="sr-only"
              disabled={roster.busy}
              onChange={(event) => {
                roster.choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
          <div className="text-sm">
            <p>
              The first line names the columns. Role is member, ebmb or admin. Semester looks like
              2026C.
            </p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-neutral-100 p-3 font-mono text-xs leading-6">
              {"name,email,role,semester\nSample Person,s1234567@rmit.edu.vn,member,2026C"}
            </pre>
          </div>
        </div>
      ) : null}

      {step.name === "preview" ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">
            Preview of {step.fileName}. Nothing is saved yet.
          </p>
          <dl className="grid grid-cols-3 gap-3">
            <Count number={of(step.preview.rows, "new")} label="New" />
            <Count number={of(step.preview.rows, "existing")} label="Existing" />
            <Count number={of(step.preview.rows, "invalid")} label="Invalid" />
          </dl>
          <Rows label="Preview rows" rows={step.preview.rows} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={roster.busy || of(step.preview.rows, "new") === 0}
              onClick={roster.save}
            >
              {roster.busy
                ? "Saving…"
                : `Create ${of(step.preview.rows, "new")} ${of(step.preview.rows, "new") === 1 ? "account" : "accounts"}`}
            </button>
            <button
              type="button"
              className={SECONDARY_BUTTON}
              disabled={roster.busy}
              onClick={roster.startOver}
            >
              Choose another file
            </button>
          </div>
        </div>
      ) : null}

      {step.name === "saved" ? (
        <div className="flex flex-col gap-4">
          <p
            role="status"
            className="rounded-2xl bg-brand-gold px-4 py-3 text-sm font-medium text-on-gold"
          >
            Saved. Invitations were sent to the new accounts.
          </p>
          <dl className="grid grid-cols-3 gap-3">
            <Count number={step.result.created} label="Created" />
            <Count number={step.result.existing} label="Already existed" />
            <Count number={step.result.invalid.length} label="Not created" />
          </dl>
          {step.result.invalid.length > 0 ? (
            <>
              <h2 className="font-semibold">Rows that were not created</h2>
              <Rows label="Invalid rows" rows={step.result.invalid} />
            </>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/accounts" className={PRIMARY_BUTTON}>
              View accounts
            </Link>
            <button type="button" className={SECONDARY_BUTTON} onClick={roster.startOver}>
              Import another file
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
