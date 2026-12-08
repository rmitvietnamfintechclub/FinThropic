import "server-only";
import { SupabaseAuditRepository } from "./repositories/audit.repository";
import { DefaultAuditService } from "./services/audit.service";

// The only door into the audit module. Other modules import from here, never from inner folders.
export type * from "./interfaces/audit.interface";

export const auditService = new DefaultAuditService(new SupabaseAuditRepository());
