import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LoadingRows } from "@/common/ui/LoadingRows";
import { SECONDARY_BUTTON } from "./styles";

/** The one h1 of a screen, with what the screen is for and its main action. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  /** A line under the title; left out on a screen that needs none. */
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="max-w-prose text-sm text-ink-muted">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

/** A status as an icon and a word together: colour is never the only signal. */
export function Badge({
  icon: Icon,
  tone = "plain",
  spin = false,
  children,
}: {
  icon?: LucideIcon;
  tone?: "plain" | "gold" | "danger";
  spin?: boolean;
  children: ReactNode;
}) {
  const tones = {
    plain: "border-neutral-300 text-ink",
    gold: "border-transparent bg-brand-gold text-on-gold",
    danger: "border-danger text-danger",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${tones[tone]}`}
    >
      {Icon ? (
        <Icon aria-hidden className={`size-3.5 ${spin ? "motion-safe:animate-spin" : ""}`} />
      ) : null}
      {children}
    </span>
  );
}

/** Loading, error and empty, for any screen that fetches. `children` shows when there is data. */
export function ListStates({
  status,
  total,
  emptyTitle,
  emptyHint,
  onRetry,
  children,
}: {
  status: "loading" | "ready" | "failed";
  /** How many there are; undefined before the first reply. */
  total: number | undefined;
  emptyTitle: string;
  emptyHint: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  if (status === "failed") {
    return (
      <div className="flex flex-col items-start gap-3 rounded-2xl border border-danger p-4">
        <p role="alert">We could not load this list. Try again.</p>
        <button type="button" className={SECONDARY_BUTTON} onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }
  if (total === 0) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-neutral-300 px-4 py-12 text-center">
        <p className="font-medium">{emptyTitle}</p>
        <p className="text-sm text-ink-muted">{emptyHint}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" aria-busy={status === "loading"}>
      {/* On the first load only: a refresh must not move the list. */}
      {total === undefined ? (
        <LoadingRows label="Loading…" className="h-14 rounded-2xl" />
      ) : (
        // The fade plays once, when the first reply replaces the grey rows.
        <div className="flex flex-col gap-3 duration-200 motion-safe:animate-in motion-safe:fade-in">
          {children}
        </div>
      )}
    </div>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-muted">
        {total} in total. Page {page} of {pages}.
      </p>
      {pages > 1 ? (
        <div className="flex gap-2">
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft aria-hidden className="size-4" />
            Previous
          </button>
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={page >= pages}
            onClick={() => onPage(page + 1)}
          >
            Next
            <ChevronRight aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}
    </nav>
  );
}
