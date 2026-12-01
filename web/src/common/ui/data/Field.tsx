import { useId, type ComponentProps, type ReactNode } from "react";
import { CONTROL } from "./styles";

/** A control with its label above. A placeholder is never the label. */
function Labelled({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string, hintId: string | undefined) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(id, hint ? `${id}-hint` : undefined)}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  invalid = false,
  ...input
}: { label: string; hint?: string; invalid?: boolean } & ComponentProps<"input">) {
  return (
    <Labelled label={label} hint={hint}>
      {(id, hintId) => (
        <input
          id={id}
          aria-invalid={invalid || undefined}
          aria-describedby={hintId}
          className={CONTROL}
          {...input}
        />
      )}
    </Labelled>
  );
}

export function SelectField({
  label,
  hint,
  options,
  ...select
}: {
  label: string;
  hint?: string;
  options: { value: string; label: string }[];
} & ComponentProps<"select">) {
  return (
    <Labelled label={label} hint={hint}>
      {(id, hintId) => (
        <select id={id} aria-describedby={hintId} className={CONTROL} {...select}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Labelled>
  );
}
