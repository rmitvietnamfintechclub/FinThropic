"use client";

import { EyeOff } from "lucide-react";
import { DataTable } from "@/common/ui/data/DataTable";
import { formatDateTime } from "@/common/ui/data/format";
import { ListStates, PageHeader, Pager } from "@/common/ui/data/parts";
import { useUnansweredQuestions } from "./useUnansweredQuestions.hook";

// Package entry: view only. Owner: Frontend 3. Wireframe screen 11 (#211). No issue or route
// defines it, and showing question text to Admins is not agreed (see contracts/unanswered.dto.ts).
export function UnansweredQuestions() {
  const screen = useUnansweredQuestions();
  const { data, status, reload } = screen.list;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Unanswered questions"
        description="Questions the documents could not answer. They show which files are missing."
      />
      <p className="flex gap-3 rounded-2xl border border-neutral-300 p-4 text-sm">
        <EyeOff aria-hidden className="size-5 flex-none text-ink-muted" />
        Who asked is never shown. A question can still contain personal details: do not copy it
        elsewhere.
      </p>

      <ListStates
        status={status}
        total={data?.total}
        emptyTitle="No unanswered questions"
        emptyHint="Every question so far was answered from the documents."
        onRetry={reload}
      >
        {data && data.items.length > 0 ? (
          <>
            <DataTable
              label="Unanswered questions"
              rows={data.items}
              rowKey={(item) => item.id}
              columns={[
                {
                  header: "Question",
                  primary: true,
                  cell: (item) => <span className="font-medium">{item.question}</span>,
                },
                {
                  header: "Asked",
                  className: "md:w-48",
                  cell: (item) => (
                    <time dateTime={item.askedAt} className="whitespace-nowrap">
                      {formatDateTime(item.askedAt)}
                    </time>
                  ),
                },
              ]}
            />
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPage={screen.setPage}
            />
          </>
        ) : null}
      </ListStates>
    </section>
  );
}
