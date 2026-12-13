import { ShieldCheck } from "lucide-react";
import Link from "next/link";

const LINK =
  "mb-1 flex min-h-11 items-center rounded-xl text-sm font-medium outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink";

/** The way back to the admin area. `compact` is the icon alone, for the closed sidebar. */
export function AdminLink({ compact }: { compact: boolean }) {
  return (
    <Link
      href="/admin"
      aria-label={compact ? "Admin" : undefined}
      title={compact ? "Admin" : undefined}
      className={`${LINK} ${compact ? "size-11 justify-center" : "gap-3 px-3"}`}
    >
      <ShieldCheck aria-hidden className="size-5 flex-none" />
      {compact ? null : "Admin"}
    </Link>
  );
}
