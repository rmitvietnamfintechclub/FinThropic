import {
  CircleDot,
  MailPlus,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { AUDIT_ACTIONS, AUDIT_ROLES, type AuditEventDto } from "@/contracts/audit.dto";

// The tags of the audit log cards, and the filter options with the same words.

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The tag of each action: an icon and a colour, so the kind of event is seen before it is read.
 * `colour` is mixed into the card's own fill and ink, so it reads in light and dark mode alike;
 * the gold one is the gold surface with ink text.
 */
const ACTIONS: Record<string, { icon: LucideIcon; colour: string | "gold" }> = {
  upload: { icon: Upload, colour: "#16a34a" },
  "delete document": { icon: Trash2, colour: "var(--color-danger)" },
  "level change": { icon: ShieldCheck, colour: "gold" },
  "create account": { icon: UserPlus, colour: "#2563eb" },
  "role change": { icon: UserCog, colour: "#9333ea" },
  deactivate: { icon: UserX, colour: "var(--color-danger)" },
  reactivated: { icon: UserCheck, colour: "#0d9488" },
  "resend invitation": { icon: MailPlus, colour: "#2563eb" },
  "password changed": { icon: KeyRound, colour: "#0d9488" },
};
const UNKNOWN_ACTION = { icon: CircleDot, colour: "#737373" };

const TAG =
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold";

export function ActionTag({ action }: { action: string }) {
  const { icon: Icon, colour } = ACTIONS[action] ?? UNKNOWN_ACTION;
  return colour === "gold" ? (
    <span className={`${TAG} border-transparent bg-brand-gold text-on-gold`}>
      <Icon aria-hidden className="size-3.5" />
      {sentence(action)}
    </span>
  ) : (
    <span
      style={{ "--tag": colour } as CSSProperties}
      className={`${TAG} [background-color:color-mix(in_srgb,var(--tag)_14%,var(--color-surface))] [border-color:color-mix(in_srgb,var(--tag)_35%,var(--color-surface))] [color:color-mix(in_srgb,var(--tag)_55%,var(--color-ink))]`}
    >
      <Icon aria-hidden className="size-3.5" />
      {sentence(action)}
    </span>
  );
}

type RoleKey = (typeof AUDIT_ROLES)[number];

const ROLES: Record<RoleKey, { label: string; look: string }> = {
  admin: { label: "Admin", look: "border-transparent bg-ink text-surface" },
  ebmb: { label: "EBMB", look: "border-transparent bg-brand-gold text-on-gold" },
  member: { label: "Member", look: "border-neutral-500 text-ink-muted" },
  system: { label: "System", look: "border-dashed border-neutral-500 text-ink-muted" },
};

/**
 * The role of whoever acted, kept apart from their name (top right of the card) so a name is not
 * read as a role: Admin is solid ink, EBMB gold, Member outlined, the system dashed.
 */
export function RoleTag({ role }: { role: RoleKey }) {
  const { label, look } = ROLES[role];
  return (
    <span className={`${TAG} ${look}`}>
      <span className="sr-only">Role: </span>
      {label}
    </span>
  );
}

/** The role key of an event: the system has no actor, otherwise the role when it happened. */
export function roleOf(event: AuditEventDto): RoleKey | null {
  return event.actor === null ? "system" : (event.actorRole ?? null);
}

/** The options of the two filters, in the words of the tags. */
export const ACTION_OPTIONS = [
  { value: "", label: "Any action" },
  ...AUDIT_ACTIONS.map((action) => ({ value: action as string, label: sentence(action) })),
];
export const ROLE_OPTIONS = [
  { value: "", label: "Any role" },
  ...AUDIT_ROLES.map((role) => ({ value: role as string, label: ROLES[role].label })),
];
