import { useEffect, useRef } from "react";
import type { useChatHistory } from "../hooks/useChatHistory.hook";

/** The title search, opened from the sidebar header (#459). Escape closes it and clears the filter. */
export function SearchField({ history }: { history: ReturnType<typeof useChatHistory> }) {
  const input = useRef<HTMLInputElement>(null);

  // A frame later, so it also wins over the drawer, which takes the focus itself when it opens.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <input
      ref={input}
      type="search"
      value={history.search}
      onChange={(event) => history.setSearch(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Only the search closes; the history drawer around it stays open.
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget
          .closest("[data-history]")
          ?.querySelector<HTMLElement>("[data-search-button]")
          ?.focus();
        history.closeSearch();
      }}
      aria-label="Search conversations by title"
      placeholder="Search by title"
      className="min-h-11 w-full rounded-xl border border-neutral-500 bg-surface px-3 text-base text-ink outline-none placeholder:text-ink-muted focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink"
    />
  );
}
