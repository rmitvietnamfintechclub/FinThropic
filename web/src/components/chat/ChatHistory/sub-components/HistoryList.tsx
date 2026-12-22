import { LoadingRows } from "@/common/ui/LoadingRows";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActiveMarker, SIDEBAR_MOTION, sidebarRowTone } from "@/common/ui/sidebar/ActiveMarker";
import { useActiveMarker } from "@/common/ui/sidebar/useActiveMarker";
import type { useChatHistory } from "../hooks/useChatHistory.hook";
import { RenameField } from "./RenameField";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ink";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function HistoryList({ history }: { history: ReturnType<typeof useChatHistory> }) {
  // The ref is taken apart from the measurement: a ref is only handed to an element.
  const { list, ...marker } = useActiveMarker(
    history.activeId,
    history.status === "ready" ? history.items : null,
  );
  // The other rows fade back only while the open conversation is in the list.
  const dim = marker.box !== null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 [@media(max-height:35rem)]:flex-none">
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

      <div className="min-h-0 flex-1 overflow-y-auto [@media(max-height:35rem)]:flex-none [@media(max-height:35rem)]:overflow-visible">
        {history.status === "loading" ? (
          <LoadingRows label="Loading your conversations…" className="h-11 rounded-xl" />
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
          <ul ref={list} className="relative flex flex-col gap-1">
            {marker.box ? <ActiveMarker box={marker.box} /> : null}
            {history.items.map((item) => {
              const active = item.id === history.activeId;
              return (
                <li
                  key={item.id}
                  data-active={active || undefined}
                  // Focusable from code only: RenameField parks the focus here for a moment.
                  tabIndex={-1}
                  className={`relative flex items-center gap-1 rounded-xl outline-none transition-[color,background-color,opacity] ${SIDEBAR_MOTION} ${sidebarRowTone(active, dim)}`}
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
