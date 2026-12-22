"use client";

import {
  Archive,
  CircleAlert,
  CircleCheck,
  CloudUpload,
  Globe,
  LoaderCircle,
  Lock,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { DataTable } from "@/common/ui/data/DataTable";
import { SelectField, TextField } from "@/common/ui/data/Field";
import { Filters } from "@/common/ui/data/Filters";
import { ConfirmDialog } from "@/common/ui/data/Modal";
import { Badge, ListStates, PageHeader, Pager } from "@/common/ui/data/parts";
import { RowMenu } from "@/common/ui/data/RowMenu";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { formatDate } from "@/common/ui/data/format";
import type { DocumentDto } from "@/contracts/documents.dto";
import type { DocumentFilters } from "./services/documentManager.service";
import { LEVEL_NAMES, useDocumentManager } from "./hooks/useDocumentManager.hook";

const STATUS = {
  uploading: { name: "Uploading", icon: CloudUpload, tone: "plain" },
  processing: { name: "Processing", icon: LoaderCircle, tone: "plain" },
  ready: { name: "Ready", icon: CircleCheck, tone: "plain" },
  failed: { name: "Failed", icon: CircleAlert, tone: "danger" },
} as const;

const version = (document: DocumentDto) =>
  document.academicYear ??
  (document.effectiveDate ? `from ${formatDate(document.effectiveDate)}` : "undated");

// Package entry: view only. Owner: Frontend 3. PBI-023.1 (#136), wireframe screen 7 (#211).
export function DocumentManager() {
  const screen = useDocumentManager();
  const { data, status, reload } = screen.list;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Documents"
        description="Every file the assistant answers from, with who may read it."
      >
        <Link href="/admin/upload" className={PRIMARY_BUTTON}>
          <Upload aria-hidden className="size-4" />
          Upload files
        </Link>
      </PageHeader>

      <Filters
        columns="sm:grid-cols-2 xl:grid-cols-4"
        active={
          [
            screen.filters.status,
            screen.filters.accessLevel,
            screen.filters.versions === "all",
          ].filter(Boolean).length
        }
        search={
          <TextField
            label="Search by name"
            type="search"
            value={screen.filters.search}
            onChange={(event) => screen.filter({ search: event.target.value })}
          />
        }
      >
        <SelectField
          label="Status"
          value={screen.filters.status}
          onChange={(value) => screen.filter({ status: value as DocumentFilters["status"] })}
          options={[
            { value: "", label: "Any status" },
            ...Object.entries(STATUS).map(([value, { name }]) => ({ value, label: name })),
          ]}
        />
        <SelectField
          label="Access level"
          value={screen.filters.accessLevel}
          onChange={(value) =>
            screen.filter({ accessLevel: value as DocumentFilters["accessLevel"] })
          }
          options={[
            { value: "", label: "Any level" },
            { value: "member", label: "Member" },
            { value: "ebmb", label: "EBMB" },
          ]}
        />
        <SelectField
          label="Versions"
          value={screen.filters.versions}
          onChange={(value) => screen.filter({ versions: value as DocumentFilters["versions"] })}
          options={[
            { value: "current", label: "Current only" },
            { value: "all", label: "Current and archived" },
          ]}
        />
      </Filters>

      <ListStates
        status={status}
        total={data?.total}
        emptyTitle={screen.filtered ? "No document matches" : "No documents yet"}
        emptyHint={
          screen.filtered ? "Change the search or the filters." : "Upload files to get started."
        }
        onRetry={reload}
      >
        {data && data.items.length > 0 ? (
          <>
            <DataTable
              label="Documents"
              rows={data.items}
              rowKey={(document) => document.id}
              columns={[
                {
                  header: "Name",
                  primary: true,
                  cell: (document) => (
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="font-medium">{document.name}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                        Version {version(document)}
                        {document.supersedes ? `, replaces ${document.supersedes.name}` : ""}
                        {document.isCurrent ? null : <Badge icon={Archive}>Archived</Badge>}
                      </span>
                    </div>
                  ),
                },
                {
                  header: "Access",
                  cell: (document) =>
                    document.accessLevel === "ebmb" ? (
                      <Badge icon={Lock} tone="gold">
                        EBMB
                      </Badge>
                    ) : (
                      <Badge icon={Globe}>Member</Badge>
                    ),
                },
                {
                  header: "Status",
                  cell: (document) => {
                    const { name, icon, tone } = STATUS[document.status];
                    return (
                      <div className="flex flex-col items-start gap-1 max-md:items-end">
                        <Badge icon={icon} tone={tone} spin={document.status === "processing"}>
                          {name}
                        </Badge>
                        {document.error ? (
                          <span className="max-w-64 text-xs text-danger">{document.error}</span>
                        ) : null}
                      </div>
                    );
                  },
                },
                {
                  header: "Owner",
                  cell: (document) => (
                    // Room for a full name on one line; below 1280 px the file name needs it more.
                    <div className="flex flex-col xl:min-w-36">
                      <span>{document.owner}</span>
                      <span className="text-xs text-ink-muted">
                        {formatDate(document.createdAt)}
                      </span>
                    </div>
                  ),
                },
                {
                  header: "Actions",
                  className: "md:text-right",
                  cell: (document) => (
                    <div className="flex items-center justify-end gap-1">
                      {document.status === "failed" ? (
                        <button
                          type="button"
                          className={SECONDARY_BUTTON}
                          onClick={() => screen.retry(document)}
                        >
                          <RotateCcw aria-hidden className="size-4" />
                          Retry
                        </button>
                      ) : null}
                      <RowMenu
                        label={`Actions for ${document.name}`}
                        actions={[
                          {
                            label: `Change access to ${LEVEL_NAMES[document.accessLevel === "member" ? "ebmb" : "member"]}`,
                            icon: document.accessLevel === "member" ? Lock : Globe,
                            onSelect: () => screen.askReclassify(document),
                          },
                          {
                            label: "Delete document",
                            icon: Trash2,
                            danger: true,
                            onSelect: () => screen.askDelete(document),
                          },
                        ]}
                      />
                    </div>
                  ),
                },
              ]}
            />
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPage={(page) => screen.filter({ page })}
            />
          </>
        ) : null}
      </ListStates>

      <ConfirmDialog {...screen.confirm} />
    </section>
  );
}
