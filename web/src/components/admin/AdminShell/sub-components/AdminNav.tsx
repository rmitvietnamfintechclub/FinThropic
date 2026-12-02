import { CircleHelp, FileText, ScrollText, Upload, Users } from "lucide-react";
import Link from "next/link";

// The admin screens, each with its own address (#211 open point: separate routes). There is no
// Chat link until it is decided whether an Admin can open the chat (docs/design/DESIGN.md).
const ITEMS = [
  { href: "/admin/documents", label: "Documents", icon: FileText },
  { href: "/admin/upload", label: "Upload files", icon: Upload },
  { href: "/admin/accounts", label: "Accounts", icon: Users },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/unanswered", label: "Unanswered", icon: CircleHelp },
];

/** `compact` is icons only, for the closed sidebar. */
export function AdminNav({
  pathname,
  compact = false,
  onNavigate,
}: {
  pathname: string;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <ul className={`flex flex-col gap-1 ${compact ? "items-center" : "p-3"}`}>
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <li key={href} className={compact ? "" : "w-full"}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={current ? "page" : undefined}
              aria-label={compact ? label : undefined}
              title={compact ? label : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink ${compact ? "size-11 justify-center" : "px-3"} ${current ? "bg-brand-gold text-on-gold" : "hover:bg-neutral-100"}`}
            >
              <Icon aria-hidden className="size-5 flex-none" />
              {compact ? null : label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
