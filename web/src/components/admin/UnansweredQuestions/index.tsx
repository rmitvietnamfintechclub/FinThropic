import { Hourglass } from "lucide-react";
import { PageHeader } from "@/common/ui/data/parts";

// Package entry: view only. Owner: Frontend 3. Wireframe screen 11 (#211). It shows no data: no
// issue or route defines it, and docs/MODELS.md lets Admins see monitoring numbers, not the text
// of a member's question. The Project Leader decides before any contract is written.
export function UnansweredQuestions() {
  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="Unanswered questions"
        description="Questions the documents could not answer would show which files are missing."
      />
      <div className="flex gap-3 rounded-2xl border border-dashed border-neutral-300 p-4 text-sm">
        <Hourglass aria-hidden className="size-5 flex-none text-ink-muted" />
        <p>
          This screen is waiting for a decision. It would show Admins what members asked, so it
          shows nothing until that is agreed.
        </p>
      </div>
    </section>
  );
}
