import { API_ROUTES } from "@/config/api-routes";
import { auditListDtoSchema, type AuditListDto } from "@/contracts/audit.dto";
import { getJson, queryString } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

export interface AuditFilters {
  actor: string;
  action: string;
  role: string;
  from: string;
  to: string;
  page: number;
}

export function listEvents(filters: AuditFilters): Promise<AuditListDto> {
  return getJson(`${API_ROUTES.audit}${queryString({ ...filters })}`, auditListDtoSchema, {
    cache: "no-store",
  });
}
