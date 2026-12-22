"use client";

import { Dialog } from "@base-ui/react/dialog";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { ResizeHandle } from "@/common/ui/sidebar/ResizeHandle";
import { useSidebarWidth } from "@/common/ui/sidebar/useSidebarWidth";
import { AdminNav } from "./sub-components/AdminNav";
import { useAdminShell } from "./hooks/useAdminShell.hook";

const ICON_BUTTON =
  "inline-grid size-11 flex-none cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink";
const HEAD = "flex flex-none items-center justify-between gap-2 py-2 pr-2 pl-4";
/** The admin sidebar: 256 px, up to 384 px. */
const SIDEBAR = { min: 256, max: 384 };
const FOOT = "flex-none border-t border-neutral-200 p-3";

function Brand() {
  return (
    <p className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
      <Image
        src="/brand/finthropic-logo.png"
        alt=""
        width={32}
        height={32}
        // The logo has dark parts, so in dark mode it sits on a small white tile.
        className="size-8 object-contain dark:rounded-lg dark:bg-white dark:p-0.5"
      />
      FinThropic
      <span className="rounded-full border border-neutral-500 px-2 py-0.5 text-xs font-medium">
        Admin
      </span>
    </p>
  );
}

// Package entry: view only. Owner: Frontend 3. The admin shell: side navigation from 1024 px, a
// drawer below (#210 item 4, DESIGN.md). It looks like the member sidebar: the logo inside it,
// and none when it is closed.
export function AdminShell({
  account,
  compactAccount,
  children,
}: {
  /** What sits at the bottom of the sidebar, such as the profile button. */
  account: ReactNode;
  compactAccount: ReactNode;
  children: ReactNode;
}) {
  // The refs are taken apart from the state: refs are only handed to elements.
  const { openRef, closeRef, ...shell } = useAdminShell();
  // Dragging the edge far to the left closes the sidebar, as the close button does.
  const sidebar = useSidebarWidth(() => shell.toggle(), SIDEBAR);
  return (
    <div className="flex h-svh flex-col overflow-hidden bg-surface text-ink lg:flex-row">
      <header className="flex flex-none items-center border-b border-neutral-200 px-2 py-1 lg:hidden">
        <button
          type="button"
          aria-label="Open sidebar"
          className={ICON_BUTTON}
          onClick={() => shell.setDrawerOpen(true)}
        >
          <PanelLeftOpen aria-hidden className="size-5" />
        </button>
      </header>

      {shell.closed ? (
        <div className="hidden w-16 flex-none flex-col items-center gap-1 border-r border-neutral-200 py-2 lg:flex">
          <div ref={openRef}>
            <button
              type="button"
              aria-label="Open sidebar"
              title="Open sidebar"
              aria-expanded={false}
              className={ICON_BUTTON}
              onClick={shell.toggle}
            >
              <PanelLeftOpen aria-hidden className="size-5" />
            </button>
          </div>
          <nav aria-label="Admin">
            <AdminNav pathname={shell.pathname} compact />
          </nav>
          <div className="mt-auto">{compactAccount}</div>
        </div>
      ) : (
        <div
          style={{ width: `${sidebar.width / 16}rem` }}
          className={`relative hidden min-h-0 flex-none flex-col border-r border-neutral-200 transition-opacity duration-150 motion-reduce:transition-none lg:flex ${sidebar.closing ? "opacity-40" : ""}`}
        >
          <div className={HEAD}>
            <Brand />
            <div ref={closeRef}>
              <button
                type="button"
                aria-label="Close sidebar"
                title="Close sidebar"
                aria-expanded
                className={ICON_BUTTON}
                onClick={shell.toggle}
              >
                <PanelLeftClose aria-hidden className="size-5" />
              </button>
            </div>
          </div>
          <nav
            aria-label="Admin"
            className="min-h-0 flex-1 overflow-y-auto p-3 [@media(max-height:35rem)]:py-0"
          >
            <AdminNav pathname={shell.pathname} />
          </nav>
          <div className={FOOT}>{account}</div>
          <ResizeHandle sidebar={sidebar} />
        </div>
      )}

      <Dialog.Root open={shell.drawerOpen} onOpenChange={shell.setDrawerOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 motion-backdrop" />
          <Dialog.Popup className="motion-drawer-left fixed inset-y-0 left-0 z-40 flex w-full flex-col bg-surface text-ink shadow-2xl sm:w-80">
            <Dialog.Title className="sr-only">Admin menu</Dialog.Title>
            <div className={HEAD}>
              <Brand />
              <Dialog.Close aria-label="Close sidebar" className={ICON_BUTTON}>
                <X aria-hidden className="size-5" />
              </Dialog.Close>
            </div>
            <nav
              aria-label="Admin"
              className="min-h-0 flex-1 overflow-y-auto p-3 [@media(max-height:35rem)]:py-0"
            >
              <AdminNav pathname={shell.pathname} onNavigate={() => shell.setDrawerOpen(false)} />
            </nav>
            <div className={FOOT}>{account}</div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
