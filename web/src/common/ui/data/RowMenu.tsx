"use client";

import { Menu } from "@base-ui/react/menu";
import { Ellipsis, type LucideIcon } from "lucide-react";
import { useRef, type ComponentProps } from "react";

export interface RowAction {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** The actions of one row, of a table or of the chat history. The rest goes to the button. */
export function RowMenu({
  label,
  actions,
  className = "",
  ...trigger
}: { label: string; actions: RowAction[]; className?: string } & Omit<
  ComponentProps<"button">,
  "children" | "className"
>) {
  // An action runs a frame after the menu has closed, when the button has the focus back. One that
  // replaces the row, such as Rename, would otherwise take the button away before that, and the
  // focus would jump out of the row.
  const picked = useRef<(() => void) | null>(null);
  return (
    <Menu.Root
      onOpenChangeComplete={(open) => {
        const run = picked.current;
        picked.current = null;
        if (!open && run) requestAnimationFrame(run);
      }}
    >
      <Menu.Trigger
        aria-label={label}
        {...trigger}
        // Ink at 8%, so it also shows on the gold row of the chat history.
        className={`inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-ink/8 focus-visible:ring-2 focus-visible:ring-ink data-popup-open:bg-ink/8 ${className}`}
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
                onClick={() => {
                  picked.current = onSelect;
                }}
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
