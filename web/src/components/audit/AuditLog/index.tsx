"use client";

import { DataTable } from "@/common/ui/data/DataTable";
import { SelectField, TextField } from "@/common/ui/data/Field";
import { formatDateTime } from "@/common/ui/data/format";
import { ListStates, PageHeader, Pager } from "@/common/ui/data/parts";
import { SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { AUDIT_ACTIONS } from "@/contracts/audit.dto";
import { useAuditLog } from "./hooks/useAuditLog.hook";

const BAD_RANGE = "“To” is before “From”, so it is not applied.";

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// Package entry: view only. Owner: Frontend 1 in the README; #138 gives the screen to Frontend 3.
// PBI-023.3, wireframe screen 10 (#211). Read only: nothing here changes the log.
export function AuditLog() {
  const screen = useAuditLog();
  const { data, status, reload } = screen.list;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader title="Audit log" description="Who did what, to what, and when. Newest first." />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <TextField
          label="Who"
          type="search"
          value={screen.filters.actor}
          onChange={(event) => screen.filter({ actor: event.target.value })}
        />
        <SelectField
          label="Action"
          value={screen.filters.action}
          onChange={(event) => screen.filter({ action: event.target.value })}
          options={[
            { value: "", label: "Any action" },
            ...AUDIT_ACTIONS.map((action) => ({ value: action, label: sentence(action) })),
          ]}
        />
        <TextField
          label="From"
          type="date"
          value={screen.filters.from}
          onChange={(event) => screen.filter({ from: event.target.value })}
        />
        <TextField
          label="To"
          type="date"
          error={screen.badRange ? BAD_RANGE : undefined}
          value={screen.filters.to}
          onChange={(event) => screen.filter({ to: event.target.value })}
        />
      </div>
      {screen.badRange ? (
        <p role="alert" className="text-sm text-danger">
          {BAD_RANGE}
        </p>
      ) : null}
      {screen.filtered ? (
        <button type="button" className={`${SECONDARY_BUTTON} self-start`} onClick={screen.clear}>
          Clear filters
        </button>
      ) : null}

      <ListStates
        status={status}
        total={data?.total}
        emptyTitle={screen.filtered ? "No event matches" : "Nothing has happened yet"}
        emptyHint={
          screen.filtered
            ? "Change or clear the filters."
            : "Uploads, deletions and account changes appear here."
        }
        onRetry={reload}
      >
        {data && data.items.length > 0 ? (
          <>
            <DataTable
              label="Audit events"
              rows={data.items}
              rowKey={(event) => event.id}
              columns={[
                {
                  header: "Action",
                  primary: true,
                  cell: (event) => <span className="font-medium">{sentence(event.action)}</span>,
                },
                { header: "Target", cell: (event) => event.target ?? "None" },
                { header: "Who", cell: (event) => event.actor ?? "System" },
                {
                  header: "When",
                  cell: (event) => (
                    <time dateTime={event.time} className="whitespace-nowrap">
                      {formatDateTime(event.time)}
                    </time>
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
    </section>
  );
}
