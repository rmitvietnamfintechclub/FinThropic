import type { ComponentProps, ReactNode, Ref } from "react";

// The theme's input, as on the sign-in form: white, a border that reaches 3:1, an ink focus outline,
// and 16 px text so phones do not zoom on focus (docs/design/THEME.md).
const INPUT =
  "h-12 w-full rounded-[0.625rem] border border-[#737373] bg-white px-3.5 text-base text-ink outline-none " +
  "focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink focus-visible:outline-solid " +
  "read-only:bg-neutral-50 aria-invalid:border-[#b91c1c]";

/**
 * A labelled input. The visible message is a toast; `error` turns the border red and is read by
 * screen readers when the field has focus, after the hint.
 */
export function Field({
  id,
  label,
  hint,
  error,
  inputRef,
  action,
  ...input
}: Omit<ComponentProps<"input">, "id" | "ref"> & {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** A control drawn inside the right end of the input. */
  action?: ReactNode;
}) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          {...input}
          id={id}
          ref={inputRef}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          className={action ? `${INPUT} pr-12` : INPUT}
        />
        {action}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="sr-only">
          {error}
        </p>
      )}
    </div>
  );
}
