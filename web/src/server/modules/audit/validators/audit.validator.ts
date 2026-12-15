import "server-only";
import { type AuditQueryDto, auditQueryDtoSchema } from "@/contracts/audit.dto";

// Validator: every input is checked here before a service sees it. The rules are the shared contract,
// so the audit screen and the backend agree on what a valid filter is.

/**
 * Reads and checks the query of GET /api/audit. A bad value (a page of 0, a date that is not
 * YYYY-MM-DD, an unknown role) is a ZodError, which withErrorHandler turns into 400 invalid_request.
 * Unknown parameters are dropped.
 */
export function readAuditQuery(request: Request): AuditQueryDto {
  return auditQueryDtoSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}
