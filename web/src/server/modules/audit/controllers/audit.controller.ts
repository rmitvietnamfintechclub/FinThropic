import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toAuditListDto } from "../dtos/audit.dto";
import type { AuditLogReader } from "../interfaces/audit.interface";
import { readAuditQuery } from "../validators/audit.validator";

// Controller: HTTP in, HTTP out. Validates the filter, calls the service, shapes the page.
// It runs inside withAuth and withRole(["admin"]) (app/api/audit/route.ts), so only an Admin gets here.
export function createAuditController(reader: AuditLogReader): { list: AuthedHandler } {
  return {
    async list(request) {
      const query = readAuditQuery(request);
      const page = await reader.list(query);
      // Who did what is not for a shared cache.
      return Response.json(toAuditListDto(page), { headers: { "Cache-Control": "no-store" } });
    },
  };
}
