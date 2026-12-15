import type { ComponentProps } from "react";
import { TextField } from "@/common/ui/data/Field";

/**
 * A field of the create form, with what is wrong shown under it. The shared TextField already marks
 * the field and describes it to screen readers, so the shown words are hidden from them.
 */
export function FormField(props: ComponentProps<typeof TextField>) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <TextField {...props} />
      {props.error ? (
        <p aria-hidden="true" className="text-sm text-danger">
          {props.error}
        </p>
      ) : null}
    </div>
  );
}
