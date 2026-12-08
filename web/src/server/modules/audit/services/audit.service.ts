import "server-only";
import type { AuditEvent, AuditRepository, AuditService } from "../interfaces/audit.interface";

// Service: the minimal record() that #105 needs. #134 (PBI-022.3) adds the list and the rules.
// A failed write throws, so the caller can undo the action instead of leaving it unlogged.
export class DefaultAuditService implements AuditService {
  constructor(private readonly repository: AuditRepository) {}

  record(event: AuditEvent): Promise<void> {
    return this.repository.insert(event);
  }
}
