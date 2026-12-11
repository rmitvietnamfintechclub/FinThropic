import "server-only";
import { createAuditController } from "./controllers/audit.controller";
import type { AuditService } from "./interfaces/audit.interface";
import { SupabaseAuditRepository } from "./repositories/audit.repository";
import { DefaultAuditService } from "./services/audit.service";

// The only door into the audit module. Other modules import from here, never from inner folders.
export type * from "./interfaces/audit.interface";

// The repository builds its admin client on each call, so importing this door never needs the
// environment.
const service = new DefaultAuditService(new SupabaseAuditRepository());

/** Other modules write events through this, exactly once per sensitive action. They never read the log. */
export const auditService: AuditService = service;

/** GET /api/audit, for app/api/audit/route.ts. */
export const auditController = createAuditController(service);
