import { FileText, MessageSquare, ScrollText, Upload, Users } from "lucide-react";
import Link from "next/link";
import { ActiveMarker, SIDEBAR_MOTION, sidebarRowTone } from "@/common/ui/sidebar/ActiveMarker";
import { useActiveMarker } from "@/common/ui/sidebar/useActiveMarker";

// The admin screens, each with its own address (#211 open point: separate routes), then the chat:
// Admins chat too, to check answers (decided 10 Dec 2026, #388).
// "/admin/unanswered" is only a notice until the request list (#393), which adds its item here.
const ITEMS = [
  { href: "/admin/documents", label: "Documents", icon: FileText },
  { href: "/admin/upload", label: "Upload files", icon: Upload },
  { href: "/admin/accounts", label: "Accounts", icon: Users },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/chat", label: "Chat", icon: MessageSquare },
];

/** `compact` is icons only, for the closed sidebar. The open one gets the chat sidebar's look. */
export function AdminNav({
  pathname,
  compact = false,
  onNavigate,
}: {
  pathname: string;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // The ref is taken apart from the measurement: a ref is only handed to an element.
  const { list, ...marker } = useActiveMarker(
    ITEMS.find((item) => isCurrent(item.href))?.href ?? null,
    pathname,
  );
  // The other items fade back only while the current page has an item, and not in the icon strip.
  const dim = !compact && marker.box !== null;
  return (
    <ul ref={list} className={`relative flex flex-col gap-1 ${compact ? "items-center" : ""}`}>
      {compact || !marker.box ? null : <ActiveMarker box={marker.box} />}
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const current = isCurrent(href);
        return (
          <li
            key={href}
            data-active={current && !compact ? true : undefined}
            className={compact ? "" : "relative w-full"}
          >
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={current ? "page" : undefined}
              aria-label={compact ? label : undefined}
              title={compact ? label : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                compact
                  ? `size-11 justify-center ${current ? "bg-brand-gold text-on-gold" : "hover:bg-neutral-100"}`
                  : `px-3 transition-[color,background-color,opacity] ${SIDEBAR_MOTION} ${sidebarRowTone(current, dim)}`
              }`}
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
