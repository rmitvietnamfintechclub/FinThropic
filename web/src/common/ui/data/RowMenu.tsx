"use client";

import { Menu } from "@base-ui/react/menu";
import { Ellipsis, type LucideIcon } from "lucide-react";

export interface RowAction {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** The actions of one table row. */
export function RowMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        className="inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink data-popup-open:bg-neutral-100"
      >
        <Ellipsis aria-hidden className="size-5" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={4} className="z-50 outline-none">
          <Menu.Popup className="motion-pop min-w-52 rounded-2xl border border-neutral-200 bg-surface p-1.5 text-ink shadow-2xl outline-none">
            {actions.map(({ label: name, icon: Icon, danger, disabled, onSelect }) => (
              <Menu.Item
                key={name}
                disabled={disabled}
                onClick={onSelect}
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium outline-none select-none data-disabled:cursor-default data-disabled:opacity-50 data-highlighted:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-inset ${danger ? "text-danger" : ""}`}
              >
                <Icon aria-hidden className="size-4" />
                {name}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
