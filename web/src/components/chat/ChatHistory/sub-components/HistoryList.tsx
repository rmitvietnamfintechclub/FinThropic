import { Pencil, Plus, Trash2 } from "lucide-react";
import { useActiveMarker } from "../hooks/useActiveMarker.hook";
import type { useChatHistory } from "../hooks/useChatHistory.hook";
import { RenameField } from "./RenameField";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ink";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

// Product motion is 150 to 200 ms (THEME.md); none with reduced motion.
const MOTION = "duration-200 ease-out motion-reduce:transition-none";

export function HistoryList({ history }: { history: ReturnType<typeof useChatHistory> }) {
  const marker = useActiveMarker(
    history.activeId,
    history.status === "ready" ? history.items : null,
  );
  // The other rows fade back only while the open conversation is in the list.
  const dim = marker.box !== null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <button
        type="button"
        data-new-chat
        onClick={() => history.show(null)}
        className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-brand-navy px-4 text-sm font-medium text-on-navy hover:brightness-125 focus-visible:ring-offset-2 ${FOCUS}`}
      >
        <Plus aria-hidden className="size-4" />
        New chat
      </button>

      {history.total > 0 ? (
        <input
          type="search"
          value={history.search}
          onChange={(event) => history.setSearch(event.target.value)}
          aria-label="Search conversations by title"
          placeholder="Search by title"
          className={`min-h-11 w-full rounded-xl border border-neutral-500 bg-surface px-3 text-base text-ink placeholder:text-ink-muted ${FOCUS}`}
        />
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {history.status === "loading" ? (
          <p role="status" className="p-2 text-sm text-ink-muted">
            Loading your conversations…
          </p>
        ) : null}
        {history.status === "failed" ? (
          <div className="flex flex-col items-start gap-2 p-2 text-sm">
            <p role="alert">We could not load your conversations.</p>
            <button
              type="button"
              onClick={history.retry}
              className={`min-h-11 cursor-pointer rounded-full border border-neutral-500 px-4 font-medium ${FOCUS}`}
            >
              Try again
            </button>
          </div>
        ) : null}
        {history.status === "ready" && history.total === 0 ? (
          <div className="flex flex-col gap-1 p-2 text-sm">
            <p className="font-medium">No conversations yet</p>
            <p className="text-ink-muted">Start a new chat to see it here.</p>
          </div>
        ) : null}
        {history.status === "ready" && history.total > 0 && history.items.length === 0 ? (
          <p className="p-2 text-sm text-ink-muted">No conversation matches your search.</p>
        ) : null}
        {history.status === "ready" ? (
          <ul ref={marker.list} className="relative flex flex-col gap-1">
            {marker.box ? (
              <li
                aria-hidden
                data-marker
                className={`pointer-events-none absolute inset-x-0 top-0 rounded-xl bg-brand-gold ${marker.box.slide ? `transition-[transform,height] ${MOTION}` : ""}`}
                style={{
                  height: marker.box.height,
                  transform: `translateY(${marker.box.top}px)`,
                }}
              />
            ) : null}
            {history.items.map((item) => {
              const active = item.id === history.activeId;
              return (
                <li
                  key={item.id}
                  data-active={active || undefined}
                  // Focusable from code only: RenameField parks the focus here for a moment.
                  tabIndex={-1}
                  className={`relative flex outline-none items-center gap-1 rounded-xl transition-[color,background-color,opacity] ${MOTION} ${
                    active
                      ? `text-on-gold ${dim ? "" : "bg-brand-gold"}`
                      : dim
                        ? "text-ink-muted opacity-80 hover:bg-neutral-100 hover:text-ink hover:opacity-100 focus-within:text-ink focus-within:opacity-100"
                        : "text-ink hover:bg-neutral-100"
                  }`}
                >
                  {history.editingId === item.id ? (
                    <RenameField
                      id={item.id}
                      title={item.title}
                      detail={dateFormat.format(new Date(item.updatedAt))}
                      saving={history.renaming}
                      onSave={(title) => void history.rename(item, title)}
                      onCancel={history.cancelRename}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => history.show(item.id)}
                        aria-current={active ? "page" : undefined}
                        className={`min-h-11 min-w-0 flex-1 cursor-pointer rounded-xl px-3 py-2 text-left ${FOCUS}`}
                      >
                        <span
                          className={`block truncate text-sm ${active ? "font-semibold" : "font-medium"}`}
                        >
                          {item.title}
                        </span>
                        <span className={`block text-xs ${dim && !active ? "" : "opacity-75"}`}>
                          {dateFormat.format(new Date(item.updatedAt))}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-rename={item.id}
                        onClick={() => history.startRename(item)}
                        aria-label={`Rename conversation: ${item.title}`}
                        className={`inline-grid size-11 flex-none cursor-pointer place-items-center rounded-full hover:bg-black/5 ${FOCUS}`}
                      >
                        <Pencil aria-hidden className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => history.askDelete(item)}
                        aria-label={`Delete conversation: ${item.title}`}
                        className={`mr-1 inline-grid size-11 flex-none cursor-pointer place-items-center rounded-full hover:bg-black/5 ${FOCUS}`}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
