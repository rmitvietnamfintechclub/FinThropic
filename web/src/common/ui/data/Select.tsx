"use client";

import { CSPProvider } from "@base-ui/react/csp-provider";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { CONTROL } from "./styles";

export interface SelectProps {
  id?: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

/** Picks one of a few options. Looks like the text fields; its list looks like the row menu. */
export function Select({ value, options, onChange, disabled, ...trigger }: SelectProps) {
  return (
    // The list would add a <style> element that our Content Security Policy blocks and we do not use.
    <CSPProvider disableStyleElements>
      <BaseSelect.Root
        items={options}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
      >
        <BaseSelect.Trigger
          {...trigger}
          className={`group flex cursor-pointer items-center justify-between gap-2 text-left hover:bg-neutral-50 disabled:cursor-default disabled:hover:bg-surface ${CONTROL}`}
        >
          <BaseSelect.Value className="min-w-0 truncate" />
          <ChevronDown
            aria-hidden
            className="size-4 flex-none text-ink-muted transition-transform duration-150 group-data-popup-open:rotate-180 motion-reduce:transition-none"
          />
        </BaseSelect.Trigger>
        <BaseSelect.Portal>
          <BaseSelect.Positioner
            sideOffset={4}
            alignItemWithTrigger={false}
            className="z-50 outline-none"
          >
            <BaseSelect.Popup className="motion-pop max-h-[min(20rem,var(--available-height))] w-(--anchor-width) min-w-44 overflow-y-auto rounded-2xl border border-neutral-200 bg-surface p-1 text-ink shadow-2xl outline-none">
              {options.map((option) => (
                <BaseSelect.Item
                  key={option.value}
                  value={option.value}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-base outline-none select-none data-highlighted:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-inset"
                >
                  <BaseSelect.ItemText className="min-w-0 [overflow-wrap:anywhere]">
                    {option.label}
                  </BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="flex-none">
                    <Check aria-hidden className="size-4" />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </BaseSelect.Portal>
      </BaseSelect.Root>
    </CSPProvider>
  );
}
