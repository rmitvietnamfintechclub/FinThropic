import { z } from "zod";
import { pageOf, pageQueryShape } from "./paging";
import { roleDtoSchema } from "./roles";

// GET /api/audit (#134; the screen is #138). The route sends the action names below; the database
// stores a key for each (`account.create` is "create account"), mapped in the audit module's constants.

export const AUDIT_ACTIONS = [
  "upload",
  "delete document",
  "level change",
  "create account",
  "role change",
  "deactivate",
  "reactivated",
  "resend invitation",
  "password changed",
  "request sent",
  "request taken",
  "request answered",
  "request rejected",
] as const;

/** The roles an event can be filtered by; "system" is an event with no actor. */
export const AUDIT_ROLES = ["admin", "ebmb", "member", "system"] as const;

export const auditEventDtoSchema = z.object({
  id: z.uuid(),
  /** Who acted, by name. Null means the system. */
  actor: z.string().nullable(),
  /**
   * The actor's role, so the screen can mark who acted. Null for the system; left out when the
   * log does not know it. The real route reads it from `profiles`, as `audit_logs` has no role column.
   */
  actorRole: roleDtoSchema.nullable().optional(),
  action: z.string().min(1),
  /** What it was done to. For an event on several things, a summary such as "6 files". */
  target: z.string().nullable(),
  /**
   * For an event on several things, such as a batch upload, every one of them. Left out when there
   * is just the one in `target`.
   */
  targets: z.array(z.string()).optional(),
  time: z.iso.datetime({ offset: true }),
});

export const auditListDtoSchema = pageOf(auditEventDtoSchema);

export const auditQueryDtoSchema = z.object({
  ...pageQueryShape,
  actor: z.string().max(200).default(""),
  action: z.string().max(100).default(""),
  /** Only events by someone of this role, or by the system. */
  role: z.enum(["", ...AUDIT_ROLES]).default(""),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export type AuditEventDto = z.infer<typeof auditEventDtoSchema>;
export type AuditListDto = z.infer<typeof auditListDtoSchema>;
export type AuditQueryDto = z.infer<typeof auditQueryDtoSchema>;
