import "server-only";
import type { AuditQueryDto } from "@/contracts/audit.dto";
import { AUDIT_ACTION_NAMES_BY_KEY, CLUB_UTC_OFFSET } from "../constants/audit.constants";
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

/** The instant a "2026-12-08" day starts in Vietnam, as ISO 8601 in UTC ("2026-12-07T17:00:00.000Z"). */
const startOf = (day: string) => new Date(`${day}T00:00:00.000${CLUB_UTC_OFFSET}`).toISOString();

/** The day after a "2026-12-08" day, in the same form ("2026-12-09"). Counted on the calendar only. */
function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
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
      // Whole days in Vietnam, as the screen shows them.
      since: query.from ? startOf(query.from) : null,
      // "to" is inclusive: every event before the next day starts.
      before: query.to ? startOf(nextDay(query.to)) : null,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { events, page: query.page, pageSize: query.pageSize, total };
  }
}
