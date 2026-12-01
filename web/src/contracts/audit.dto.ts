import { z } from "zod";
import { pageOf, pageQueryShape } from "./paging";

// GET /api/audit (planned, #134, #138). PROPOSED: the action names are not fixed anywhere.

export const AUDIT_ACTIONS = [
  "upload",
  "delete document",
  "level change",
  "create account",
  "role change",
  "deactivate",
  "reactivated",
] as const;

export const auditEventDtoSchema = z.object({
  id: z.uuid(),
  /** Who acted, by name. Null means the system. */
  actor: z.string().nullable(),
  action: z.string().min(1),
  target: z.string().nullable(),
  time: z.iso.datetime(),
});

export const auditListDtoSchema = pageOf(auditEventDtoSchema);

export const auditQueryDtoSchema = z.object({
  ...pageQueryShape,
  actor: z.string().max(200).default(""),
  action: z.string().max(100).default(""),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export type AuditEventDto = z.infer<typeof auditEventDtoSchema>;
export type AuditListDto = z.infer<typeof auditListDtoSchema>;
