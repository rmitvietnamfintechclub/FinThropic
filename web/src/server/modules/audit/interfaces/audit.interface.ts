import "server-only";
import type { AuditQueryDto } from "@/contracts/audit.dto";
import type { AUDIT_ACTIONS } from "../constants/audit.constants";

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** One sensitive action, written to audit_logs. */
export interface AuditEvent {
  /** Who acted: the signed-in person's user id, from the session. */
  actorId: string;
  action: AuditAction;
  /**
   * What was acted on, written so the log still reads after it is gone:
   * - an account (`account.*`): its user id; the log shows the account's email while it exists.
   * - one document: its file name, since a deleted document leaves no row to look up.
   * - a batch upload: a summary such as "6 files", with every file name in `metadata.files`.
   * - a request for a missing document (`request.*`): its id, never the question.
   */
  target: string;
  /**
   * A few facts that explain the event, such as `{ role: "member" }` or `{ files: [...] }`.
   * Never a password, a token or document text.
   */
  metadata?: Record<string, string | string[] | null>;
}

/** The roles an Admin can filter the log by; "system" is an event with no actor. */
export type AuditRoleFilter = Exclude<AuditQueryDto["role"], "">;

/** A filter on the log, in stored values: the service has already turned names into keys and days into times. */
export interface AuditListFilter {
  /** Part of the actor's name, any case. Empty: everyone. */
  actorName: string;
  /** A stored action key. Null: every action. */
  action: string | null;
  role: AuditRoleFilter | null;
  /** Inclusive, an ISO time in UTC. */
  since: string | null;
  /** Exclusive, an ISO time in UTC. */
  before: string | null;
  page: number;
  pageSize: number;
}

/** One stored event, with what the log knows now about the people in it (view audit_events). */
export interface StoredAuditEvent {
  id: string;
  /** Null: the system. */
  actor: string | null;
  /** Null for the system, or when the actor's profile is gone. */
  actorName: string | null;
  /** As stored in profiles; null for the system, or when the profile is gone. */
  actorRole: string | null;
  action: string;
  target: string | null;
  /** For an account event, the email of that account while it exists. */
  targetEmail: string | null;
  metadata: unknown;
  time: string;
}

export interface AuditPage {
  events: StoredAuditEvent[];
  page: number;
  pageSize: number;
  total: number;
}

/** The only door into the audit module for other modules: they write events, never read them. */
export interface AuditService {
  record(event: AuditEvent): Promise<void>;
}

/** The log as an Admin reads it (GET /api/audit). Only this module's controller uses it. */
export interface AuditLogReader {
  list(query: AuditQueryDto): Promise<AuditPage>;
}

export interface AuditRepository {
  insert(event: AuditEvent): Promise<void>;
  list(filter: AuditListFilter): Promise<{ events: StoredAuditEvent[]; total: number }>;
}
