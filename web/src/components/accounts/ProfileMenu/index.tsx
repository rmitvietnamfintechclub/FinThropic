"use client";

import { Menu } from "@base-ui/react/menu";
import { ChevronsUpDown, LogOut, Settings } from "lucide-react";
import { ROLE_NAMES } from "./sub-components/AccountTab";
import { AdminLink } from "./sub-components/AdminLink";
import { Avatar } from "./sub-components/Avatar";
import { SettingsDialog } from "./sub-components/SettingsDialog";
import { useProfileMenu } from "./hooks/useProfileMenu.hook";

const TRIGGER =
  "flex cursor-pointer items-center rounded-2xl outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink data-popup-open:bg-neutral-100";
const ITEM =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium outline-none select-none data-highlighted:bg-neutral-100 data-disabled:cursor-default data-disabled:opacity-60";

// Package entry: view only. Owner: Frontend 3. The profile button of the member shell, laid out
// like Claude's web app: avatar and name at the bottom of the sidebar, opening a menu with
// Settings and Sign out. `compact` is the avatar alone, for the closed sidebar.
export function ProfileMenu({
  compact = false,
  adminLink = false,
}: {
  compact?: boolean;
  /** Put a link to the admin area above the button, for an Admin only. The chat page asks for it. */
  adminLink?: boolean;
}) {
  const profile = useProfileMenu();
  const name = profile.account?.name ?? "";

  return (
    <>
      {/* Display only: the server decides who may open the admin area. */}
      {adminLink && profile.account?.role === "admin" ? <AdminLink compact={compact} /> : null}
      <Menu.Root>
        <Menu.Trigger
          aria-label={name ? `Account menu for ${name}` : "Account menu"}
          className={
            compact
              ? `${TRIGGER} size-11 justify-center`
              : `${TRIGGER} w-full gap-3 p-1.5 text-left`
          }
        >
          <Avatar name={name} src={profile.account?.avatarUrl} />
          {compact ? null : (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{name || "Your account"}</span>
                <span className="block text-xs text-ink-muted">
                  {profile.account ? ROLE_NAMES[profile.account.role] : " "}
                </span>
              </span>
              <ChevronsUpDown aria-hidden className="size-4 flex-none text-ink-muted" />
            </>
          )}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="top" align="start" sideOffset={8} className="z-50 outline-none">
            <Menu.Popup className="motion-pop w-60 rounded-2xl border border-neutral-200 bg-surface p-1.5 text-ink shadow-2xl outline-none">
              {profile.account ? (
                <p className="truncate px-3 py-2 text-xs text-ink-muted">{profile.account.email}</p>
              ) : null}
              <Menu.Item className={ITEM} onClick={() => profile.setSettingsOpen(true)}>
                <Settings aria-hidden className="size-4" />
                Settings
              </Menu.Item>
              <Menu.Item
                className={ITEM}
                disabled={profile.signingOut}
                onClick={() => void profile.leave()}
              >
                <LogOut aria-hidden className="size-4" />
                {profile.signingOut ? "Signing out…" : "Sign out"}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <SettingsDialog open={profile.settingsOpen} onOpenChange={profile.setSettingsOpen} />
    </>
  );
}
