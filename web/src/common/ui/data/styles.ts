// One look for the controls of the admin screens. Theme tokens only, so dark mode works.

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const BUTTON = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-sm font-medium whitespace-nowrap ${FOCUS} transition-transform duration-150 motion-reduce:transition-none motion-safe:not-disabled:active:scale-[0.97] disabled:cursor-default`;

export const PRIMARY_BUTTON = `${BUTTON} bg-brand-navy text-on-navy hover:brightness-125 disabled:bg-neutral-200 disabled:text-neutral-500 disabled:hover:brightness-100`;
export const SECONDARY_BUTTON = `${BUTTON} border border-neutral-500 text-ink hover:bg-neutral-100 disabled:opacity-60`;
export const DANGER_BUTTON = `${BUTTON} bg-red-700 text-white hover:brightness-110 disabled:opacity-60`;

export const CONTROL = `min-h-11 w-full rounded-xl border border-neutral-500 bg-surface px-3 text-base text-ink ${FOCUS} aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger disabled:opacity-60`;
