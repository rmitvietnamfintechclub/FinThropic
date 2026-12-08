import "server-only";
import type { AuditQueryDto } from "@/contracts/audit.dto";
import { AUDIT_ACTION_NAMES_BY_KEY } from "../constants/audit.constants";
import type {
  AuditEvent,
  AuditLogReader,
  AuditPage,
  AuditRepository,
  AuditService,
} from "../interfaces/audit.interface";

/** The stored key of each action name the screen filters by ("create account" is "account.create"). */
const KEY_BY_NAME = new Map<string, string>(
  Object.entries(AUDIT_ACTION_NAMES_BY_KEY).map(([key, name]) => [name, key]),
);

/** Midnight UTC of a "2026-12-08" day; the screen's date filter covers whole days in UTC. */
const startOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

function dayAfter(day: string): string {
  const next = startOf(day);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

// Service: writes one event per sensitive action, and reads the log for the Admin screen.
// A failed write throws, so the caller can undo the action instead of leaving it unlogged.
export class DefaultAuditService implements AuditService, AuditLogReader {
  constructor(private readonly repository: AuditRepository) {}

  record(event: AuditEvent): Promise<void> {
    return this.repository.insert(event);
  }

  async list(query: AuditQueryDto): Promise<AuditPage> {
    const { events, total } = await this.repository.list({
      actorName: query.actor.trim(),
      // A name the log does not know is looked up as typed, so it simply finds nothing.
      action: query.action ? (KEY_BY_NAME.get(query.action) ?? query.action) : null,
      role: query.role || null,
      since: query.from ? startOf(query.from).toISOString() : null,
      // "to" is inclusive: every event before the next day starts.
      before: query.to ? dayAfter(query.to) : null,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { events, page: query.page, pageSize: query.pageSize, total };
  }
}
