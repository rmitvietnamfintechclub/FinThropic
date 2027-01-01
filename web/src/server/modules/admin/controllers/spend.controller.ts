import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { SpendService } from "../interfaces/admin.interface";

// Controller: HTTP in, HTTP out. GET /api/admin/ai-spend (#559). Runs inside withAuth and
// withRole(["admin"]) (app/api/admin/ai-spend/route.ts): a member gets 403 (PBI-053 AC5).
export function createSpendController(service: SpendService): { show: AuthedHandler } {
  return {
    async show() {
      return Response.json(await service.current(), { headers: { "Cache-Control": "no-store" } });
    },
  };
}
