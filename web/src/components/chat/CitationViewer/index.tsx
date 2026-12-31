"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useMediaQuery, WIDE_SCREEN } from "@/hooks/useMediaQuery";
import { SourceContent } from "./sub-components/SourceContent";
import { useCitationViewer } from "./hooks/useCitationViewer.hook";

const CLOSE =
  "inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink";
const HEADER = "flex items-center justify-between border-b border-neutral-200 py-2 pr-2 pl-4";
/** The part that scrolls. It takes the focus, so a long page can be read with the keyboard. */
const PANEL = {
  role: "region",
  "aria-label": "Source text",
  tabIndex: 0,
  "data-source-panel": "",
  className:
    "min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
};

// Package entry: view only. Owner: Frontend 3. PBI-019, wireframe screen 5 (#210).
// From 1024 px the source sits beside the chat; below, it lies over it, full screen on a phone.
export function CitationViewer() {
  const viewer = useCitationViewer();
  const wide = useMediaQuery(WIDE_SCREEN);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = viewer.citation !== null;
  const title = `Source ${viewer.citation?.number ?? ""}`;

  // Beside the chat the panel is not a dialog, so focus is moved and returned by hand.
  useEffect(() => {
    if (!open || !wide) return;
    opener.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener.current?.focus();
  }, [open, wide]);

  if (!open) return null;

  if (wide) {
    return (
      <aside
        aria-label={title}
        className="flex min-h-0 w-[22rem] flex-none flex-col border-l border-neutral-200 xl:w-[26rem]"
        onKeyDown={(event) => {
          if (event.key === "Escape") viewer.close();
        }}
      >
        <div className={HEADER}>
          <h2 className="font-semibold">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={viewer.close}
            aria-label="Close source"
            className={CLOSE}
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div {...PANEL}>
          <SourceContent viewer={viewer} />
        </div>
      </aside>
    );
  }

  return (
    <Dialog.Root open onOpenChange={(next) => !next && viewer.close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 motion-backdrop" />
        <Dialog.Popup className="motion-drawer-right fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-surface text-ink shadow-2xl sm:w-[28rem]">
          <div className={HEADER}>
            <Dialog.Title className="font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close source" className={CLOSE}>
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          <div {...PANEL}>
            <SourceContent viewer={viewer} />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
