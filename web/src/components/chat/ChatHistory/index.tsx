"use client";

import { Dialog } from "@base-ui/react/dialog";
import { PanelLeftClose, PanelLeftOpen, Search, SquarePen, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { ResizeHandle } from "@/common/ui/sidebar/ResizeHandle";
import { useSidebarWidth } from "@/common/ui/sidebar/useSidebarWidth";
import { useMediaQuery, WIDE_SCREEN } from "@/hooks/useMediaQuery";
import { useChatStore } from "@/stores/chat.store";
import { Brand } from "./sub-components/Brand";
import { DeleteDialog } from "./sub-components/DeleteDialog";
import { HistoryList } from "./sub-components/HistoryList";
import { IconButton } from "./sub-components/IconButton";
import { useChatHistory } from "./hooks/useChatHistory.hook";

const HEAD = "flex flex-none items-center justify-between gap-2 py-2 pr-2 pl-4";
/** The chat sidebar: 288 px, up to 448 px for long titles. */
const SIDEBAR = { min: 288, max: 448 };
const FOOT = "flex-none border-t border-neutral-200 p-3";
// On a short screen "New chat" and the search scroll away with the list, to give it room.
const SCROLL = "flex min-h-0 flex-1 flex-col [@media(max-height:35rem)]:overflow-y-auto";

// Package entry: view only. Owner: Frontend 3. PBI-029, wireframe screens 6 and 13 (#210).
// The left sidebar, laid out like Claude's web app: the logo and the close button at the top, the
// conversations in the middle, the account at the bottom. Closed, a narrow strip of icons is left,
// without the logo. Below 1024 px it is a drawer, opened from a slim top bar.
export function ChatHistory({
  account,
  compactAccount,
}: {
  /** What sits at the bottom of the open sidebar, such as the profile button. */
  account?: ReactNode;
  /** The same, as one icon, for the closed sidebar. */
  compactAccount?: ReactNode;
}) {
  const history = useChatHistory();
  const wide = useMediaQuery(WIDE_SCREEN);
  const open = useChatStore((state) => state.historyOpen);
  const setOpen = useChatStore((state) => state.setHistoryOpen);
  const hidden = useChatStore((state) => state.sidebarHidden);
  const toggle = useChatStore((state) => state.toggleSidebar);
  const openRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLDivElement>(null);
  const barOpenRef = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);

  // The pressed button disappears, so focus moves to the one that undoes it.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (hidden ? openRef : closeRef).current?.querySelector("button")?.focus();
  }, [hidden]);

  // Next.js keeps a page you leave: the drawer must not be open on coming back.
  useEffect(() => () => setOpen(false), [setOpen]);

  const drawerOpen = open && !wide;

  // Ctrl+K or Cmd+K searches from anywhere on the page, so it first opens the closed sidebar.
  const searchFromKeyboard = useEffectEvent((event: KeyboardEvent) => {
    if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
    if (history.total === 0 || history.toDelete) return;
    event.preventDefault();
    if (!wide) setOpen(true);
    else if (hidden) toggle();
    history.openSearch();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => searchFromKeyboard(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  const searchButton =
    history.total > 0 ? (
      <IconButton
        label="Search chats"
        icon={Search}
        data-search-button
        aria-expanded={history.searching}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={history.openSearch}
      />
    ) : null;
  // Opened from the drawer, the question is nested in it. As a second dialog beside it, the
  // drawer would be hidden from screen readers while it still held the focus.
  const deleteDialog = (
    <DeleteDialog
      title={history.toDelete?.title ?? null}
      deleting={history.deleting}
      onCancel={history.cancelDelete}
      onConfirm={() => void history.confirmDelete()}
      // Deleting the open conversation also closes the drawer, so its "New chat" is going too.
      finalFocus={() =>
        !wide && !useChatStore.getState().historyOpen
          ? (barOpenRef.current ?? true)
          : history.focusAfterDelete()
      }
    />
  );

  const press = () => {
    pressed.current = true;
    toggle();
  };
  const newChat = () => history.show(null);
  // Dragging the edge far to the left closes the sidebar, as the close button does.
  const sidebar = useSidebarWidth(press, SIDEBAR);

  return (
    <>
      {/* Phones and tablets. CSS decides what shows, so nothing jumps before the script runs. */}
      <header className="flex flex-none items-center justify-between border-b border-neutral-200 px-2 py-1 lg:hidden">
        <IconButton
          ref={barOpenRef}
          label="Open sidebar"
          icon={PanelLeftOpen}
          onClick={() => setOpen(true)}
        />
        <IconButton label="New chat" icon={SquarePen} onClick={newChat} />
      </header>

      {hidden ? (
        <div className="hidden w-16 flex-none flex-col items-center gap-1 border-r border-neutral-200 py-2 lg:flex">
          <div ref={openRef}>
            <IconButton
              label="Open sidebar"
              icon={PanelLeftOpen}
              aria-expanded={false}
              onClick={press}
            />
          </div>
          <IconButton label="New chat" icon={SquarePen} onClick={newChat} />
          <div className="mt-auto">{compactAccount}</div>
        </div>
      ) : null}

      {/* It stays mounted while closed, so the list, the search and the width are kept. Its
          right edge can be dragged to show more of long titles. */}
      <div
        data-history
        style={{ width: `${sidebar.width / 16}rem` }}
        className={`relative hidden min-h-0 flex-none flex-col border-r border-neutral-200 transition-opacity duration-150 motion-reduce:transition-none ${sidebar.closing ? "opacity-40" : ""} ${hidden ? "" : "lg:flex"}`}
      >
        <div className={HEAD}>
          <Brand />
          <div className="flex">
            {searchButton}
            <div ref={closeRef}>
              <IconButton
                label="Close sidebar"
                icon={PanelLeftClose}
                aria-expanded
                onClick={press}
              />
            </div>
          </div>
        </div>
        <nav aria-label="Chat history" className={SCROLL}>
          <HistoryList history={history} />
        </nav>
        {account ? <div className={FOOT}>{account}</div> : null}
        <ResizeHandle sidebar={sidebar} />
      </div>

      <Dialog.Root
        open={drawerOpen}
        onOpenChange={setOpen}
        // A nested delete question that closes with the drawer can leave the focus on the page.
        onOpenChangeComplete={(next) => {
          const active = document.activeElement;
          if (!next && (!active || active === document.body)) barOpenRef.current?.focus();
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 motion-backdrop" />
          <Dialog.Popup
            // Choosing a conversation closes the drawer from inside, so there is no trigger to
            // return to: without this the focus falls back to the page.
            finalFocus={barOpenRef}
            data-history
            className="motion-drawer-left fixed inset-y-0 left-0 z-40 flex w-full flex-col bg-surface text-ink shadow-2xl sm:w-80"
          >
            <Dialog.Title className="sr-only">Chat history</Dialog.Title>
            <div className={HEAD}>
              <Brand />
              <div className="flex">
                {searchButton}
                <Dialog.Close
                  aria-label="Close sidebar"
                  className="inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink"
                >
                  <X aria-hidden className="size-5" />
                </Dialog.Close>
              </div>
            </div>
            <div className={SCROLL}>
              <HistoryList history={history} />
            </div>
            {account ? <div className={FOOT}>{account}</div> : null}
            {drawerOpen ? deleteDialog : null}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      {drawerOpen ? null : deleteDialog}
    </>
  );
}
