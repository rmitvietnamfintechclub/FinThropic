import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

/** A round 44 px button with an icon only. Its name is read out and shown on hover. */
export function IconButton({
  label,
  icon: Icon,
  ...props
}: { label: string; icon: LucideIcon } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="inline-grid size-11 flex-none cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink"
      {...props}
    >
      <Icon aria-hidden className="size-5" />
    </button>
  );
}
