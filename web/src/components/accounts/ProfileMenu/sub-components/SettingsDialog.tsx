"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { Palette, UserRound, X } from "lucide-react";
import { useProfileStore } from "../profile.store";
import { AccountTab } from "./AccountTab";
import { AppearanceTab } from "./AppearanceTab";

const TAB =
  "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium whitespace-nowrap outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink aria-selected:bg-brand-gold aria-selected:text-on-gold sm:flex-none sm:justify-start";

function AccountPanel() {
  const account = useProfileStore((state) => state.account);
  const status = useProfileStore((state) => state.status);
  const load = useProfileStore((state) => state.load);
  if (account) return <AccountTab account={account} />;
  if (status !== "failed") {
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading your account…
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <p role="alert">We could not load your account.</p>
      <button
        type="button"
        onClick={() => void load()}
        className="min-h-11 cursor-pointer rounded-full border border-neutral-500 px-4 font-medium"
      >
        Try again
      </button>
    </div>
  );
}

/** Full screen on a phone. From 640 px, a box with the tabs on the left. */
export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 motion-backdrop" />
        <Dialog.Popup className="motion-pop fixed inset-0 z-50 flex flex-col bg-surface text-ink shadow-2xl sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[min(36rem,calc(100svh-2rem))] sm:w-[min(44rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="flex flex-none items-center justify-between border-b border-neutral-200 py-2 pr-2 pl-5">
            <Dialog.Title className="text-lg font-semibold">Settings</Dialog.Title>
            <Dialog.Close
              aria-label="Close settings"
              className="inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink"
            >
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          <Tabs.Root defaultValue="account" className="flex min-h-0 flex-1 flex-col sm:flex-row">
            <Tabs.List
              aria-label="Settings sections"
              className="flex flex-none gap-1 border-b border-neutral-200 p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0"
            >
              <Tabs.Tab value="account" className={TAB}>
                <UserRound aria-hidden className="size-4" />
                Account
              </Tabs.Tab>
              <Tabs.Tab value="appearance" className={TAB}>
                <Palette aria-hidden className="size-4" />
                Appearance
              </Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="account" className="min-h-0 flex-1 overflow-y-auto p-5">
              <AccountPanel />
            </Tabs.Panel>
            <Tabs.Panel value="appearance" className="min-h-0 flex-1 overflow-y-auto p-5">
              <AppearanceTab />
            </Tabs.Panel>
          </Tabs.Root>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
