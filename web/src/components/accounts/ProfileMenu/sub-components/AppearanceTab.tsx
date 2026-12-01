"use client";

import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import {
  APPEARANCE_CHOICES,
  DEFAULT_APPEARANCE,
  appearanceStore,
  type Appearance,
} from "@/common/ui/appearance/appearanceStore";

const MODES: Record<Appearance["mode"], { name: string; icon: LucideIcon }> = {
  light: { name: "Light", icon: Sun },
  dark: { name: "Dark", icon: Moon },
  system: { name: "System", icon: Monitor },
};

// Each swatch shows the two colours as globals.css sets them in the light mode.
const ACCENTS: Record<Appearance["accent"], { name: string; surface: string; button: string }> = {
  club: { name: "Club", surface: "#e4b550", button: "#020d65" },
  ocean: { name: "Ocean", surface: "#a5d8f3", button: "#075985" },
  forest: { name: "Forest", surface: "#b7e4c7", button: "#14532d" },
  plum: { name: "Plum", surface: "#e9d5ff", button: "#581c87" },
};

const NAMES = {
  corners: { rounded: "Rounded", square: "Square" },
  textSize: { default: "Default", large: "Large" },
};

/** One row of radio buttons drawn as cards. Arrow keys move between them. */
function Choice<K extends keyof Appearance>({
  legend,
  field,
  value,
  render,
}: {
  legend: string;
  field: K;
  value: Appearance[K];
  render: (choice: Appearance[K]) => ReactNode;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {(APPEARANCE_CHOICES[field] as readonly string[] as readonly Appearance[K][]).map(
          (choice) => (
            <label
              key={choice}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-neutral-500 px-4 text-sm font-medium hover:bg-neutral-100 has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
            >
              <input
                type="radio"
                name={name}
                className="peer sr-only"
                checked={value === choice}
                onChange={() => appearanceStore.set({ [field]: choice })}
              />
              {render(choice)}
              {/* A tick as well as the border, so colour is not the only signal. */}
              <Check aria-hidden className="invisible size-4 peer-checked:visible" />
            </label>
          ),
        )}
      </div>
    </fieldset>
  );
}

export function AppearanceTab() {
  const look = useSyncExternalStore(
    appearanceStore.subscribe,
    appearanceStore.get,
    appearanceStore.getOnServer,
  );
  return (
    <div className="flex flex-col gap-6">
      <Choice
        legend="Mode"
        field="mode"
        value={look.mode}
        render={(choice) => {
          const { name, icon: Icon } = MODES[choice];
          return (
            <>
              <Icon aria-hidden className="size-4" />
              {name}
            </>
          );
        }}
      />
      <Choice
        legend="Theme colour"
        field="accent"
        value={look.accent}
        render={(choice) => (
          <>
            <span aria-hidden className="flex">
              <span
                className="size-4 rounded-full"
                style={{ backgroundColor: ACCENTS[choice].surface }}
              />
              <span
                className="-ml-1.5 size-4 rounded-full"
                style={{ backgroundColor: ACCENTS[choice].button }}
              />
            </span>
            {ACCENTS[choice].name}
          </>
        )}
      />
      <Choice
        legend="Corners"
        field="corners"
        value={look.corners}
        render={(choice) => NAMES.corners[choice]}
      />
      <Choice
        legend="Text size"
        field="textSize"
        value={look.textSize}
        render={(choice) => NAMES.textSize[choice]}
      />
      <div className="flex flex-col items-start gap-3 border-t border-neutral-200 pt-4">
        <p className="text-sm text-ink-muted">
          Changes apply at once and are saved in this browser. They apply to the chat and admin
          pages; the welcome and sign-in pages keep the club colours.
        </p>
        <button
          type="button"
          onClick={() => appearanceStore.set(DEFAULT_APPEARANCE)}
          className="min-h-11 cursor-pointer rounded-full border border-neutral-500 px-5 text-sm font-medium outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink"
        >
          Reset to default
        </button>
      </div>
    </div>
  );
}
