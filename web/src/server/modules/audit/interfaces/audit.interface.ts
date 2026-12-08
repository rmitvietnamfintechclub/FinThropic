import "server-only";
import type { AUDIT_ACTIONS } from "../constants/audit.constants";

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** One sensitive action, written to audit_logs. */
export interface AuditEvent {
  /** Who acted: the signed-in person's user id, from the session. */
  actorId: string;
  action: AuditAction;
  /** What was acted on, for example the new account's user id. */
  target: string;
  /** A few facts that explain the event. Never a password, a token or document text. */
  metadata?: Record<string, string | null>;
}

/** The only door into the audit module. */
export interface AuditService {
  record(event: AuditEvent): Promise<void>;
}

export interface AuditRepository {
  insert(event: AuditEvent): Promise<void>;
}
