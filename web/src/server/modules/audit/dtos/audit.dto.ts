import type { z } from "zod";
import {
  type AuditEventDto,
  type AuditListDto,
  auditEventDtoSchema,
  auditListDtoSchema,
} from "@/contracts/audit.dto";
import {
  ACCOUNT_ACTION_PREFIX,
  AUDIT_ACTION_NAMES_BY_KEY,
  AUDIT_FILES_KEY,
} from "../constants/audit.constants";
import type { AuditPage, StoredAuditEvent } from "../interfaces/audit.interface";

/** Shown as the actor when the account that acted no longer has a profile. Never null: that means the system. */
export const REMOVED_ACCOUNT = "Removed account";

const NAME_BY_KEY = new Map<string, string>(Object.entries(AUDIT_ACTION_NAMES_BY_KEY));

/** The file names a batch upload keeps in `metadata.files`; empty for any other event. */
function filesOf(metadata: unknown): string[] {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return [];
  const files: unknown = (metadata as Record<string, unknown>)[AUDIT_FILES_KEY];
  return Array.isArray(files) ? files.filter((file) => typeof file === "string") : [];
}

/**
 * The value checked against the contract. A mismatch throws a plain Error, not a ZodError: that is
 * our data breaking the contract, so withErrorHandler logs it and answers 500, where a ZodError would
 * tell the Admin their request was wrong (400). The message names the fields only, because the
 * values can hold names and emails.
 */
function checked<S extends z.ZodType>(schema: S, value: unknown, what: string): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
  throw new Error(`${what} breaks the contract at: ${fields}`);
}

// DTO: what leaves the module. Fields are copied by name, so `metadata` and user ids never reach the
// screen, and the result is checked against the shared contract: a value the contract does not know
// is a 500, never a page the audit screen cannot read.
export function toAuditEventDto(event: StoredAuditEvent): AuditEventDto {
  const system = event.actor === null;
  const files = filesOf(event.metadata);
  return checked(
    auditEventDtoSchema,
    {
      id: event.id,
      actor: system ? null : (event.actorName ?? REMOVED_ACCOUNT),
      // Null marks the system; left out when the actor's profile is gone and the role is unknown.
      ...(system ? { actorRole: null } : event.actorRole ? { actorRole: event.actorRole } : {}),
      // An action the module does not know (none today) is shown by its key.
      action: NAME_BY_KEY.get(event.action) ?? event.action,
      // An account event stores the account's user id; the Admin sees its email while it exists.
      target: event.action.startsWith(ACCOUNT_ACTION_PREFIX)
        ? (event.targetEmail ?? event.target)
        : event.target,
      // A batch upload lists every file; `target` already holds the summary, such as "6 files".
      ...(files.length > 1 ? { targets: files } : {}),
      // Postgres answers "2026-12-08 03:04:05.123456+00"; the contract wants ISO 8601 in UTC.
      time: new Date(event.time).toISOString(),
    },
    "audit event",
  );
}

export function toAuditListDto(page: AuditPage): AuditListDto {
  return checked(
    auditListDtoSchema,
    {
      items: page.events.map(toAuditEventDto),
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
    },
    "audit page",
  );
}
