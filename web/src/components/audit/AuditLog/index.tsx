"use client";

import { SelectField, TextField } from "@/common/ui/data/Field";
import { Filters } from "@/common/ui/data/Filters";
import { ListStates, PageHeader, Pager } from "@/common/ui/data/parts";
import { SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { useAuditLog } from "./hooks/useAuditLog.hook";
import { AuditLineList } from "./sub-components/AuditLineList";
import { ACTION_OPTIONS, ROLE_OPTIONS } from "./sub-components/AuditTags";

const BAD_RANGE = "“To” is before “From”, so it is not applied.";

// Package entry: view only. Owner: Frontend 3 (#138).
// PBI-023.3, wireframe screen 10 (#211). Read only: nothing here changes the log. The events are a
// line list grouped by day (React Bits Line Sidebar style), not a table.
export function AuditLog() {
  const screen = useAuditLog();
  const { filters } = screen;
  const { data, status, reload } = screen.list;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader title="Audit log" />

      <Filters
        columns="sm:grid-cols-3 xl:grid-cols-5"
        active={[filters.action, filters.role, filters.from, filters.to].filter(Boolean).length}
        search={
          <TextField
            label="Who"
            type="search"
            value={filters.actor}
            onChange={(event) => screen.filter({ actor: event.target.value })}
          />
        }
      >
        <SelectField
          label="Action"
          value={filters.action}
          onChange={(action) => screen.filter({ action })}
          options={ACTION_OPTIONS}
        />
        <SelectField
          label="Role"
          value={filters.role}
          onChange={(role) => screen.filter({ role })}
          options={ROLE_OPTIONS}
        />
        <TextField
          label="From"
          type="date"
          value={filters.from}
          onChange={(event) => screen.filter({ from: event.target.value })}
        />
        <TextField
          label="To"
          type="date"
          error={screen.badRange ? BAD_RANGE : undefined}
          value={filters.to}
          onChange={(event) => screen.filter({ to: event.target.value })}
        />
      </Filters>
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
            <AuditLineList events={data.items} />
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
