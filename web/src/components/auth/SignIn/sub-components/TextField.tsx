import type { ComponentProps, ReactNode, Ref } from "react";
import { Input } from "@/common/ui/input";
import { Label } from "@/common/ui/label";

// Theme styling for the shared input: white, a border that reaches 3:1, an ink focus outline, and
// 16 px text so phones do not zoom on focus (docs/design/THEME.md).
const INPUT =
  "h-12 rounded-[0.625rem] border-[#737373] bg-white px-3.5 text-base text-ink md:text-base " +
  "focus-visible:border-ink focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink focus-visible:outline-solid " +
  "aria-invalid:border-[#b91c1c] aria-invalid:ring-0";

/**
 * A labelled input. The visible message is a toast; `error` turns the border red and is read by
 * screen readers when the field has focus.
 */
export function TextField({
  id,
  label,
  error,
  inputRef,
  action,
  ...input
}: Omit<ComponentProps<"input">, "id" | "ref"> & {
  id: string;
  label: string;
  error?: string;
  inputRef: Ref<HTMLInputElement>;
  /** A control drawn inside the right end of the input. */
  action?: ReactNode;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          {...input}
          id={id}
          ref={inputRef}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={action ? `${INPUT} pr-12` : INPUT}
        />
        {action}
      </div>
      {error && (
        <p id={errorId} className="sr-only">
          {error}
        </p>
      )}
    </div>
  );
}
