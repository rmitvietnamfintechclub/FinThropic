import "server-only";
import { auditService } from "@/server/modules/audit";
import { createRequestController } from "./controllers/request.controller";
import { SupabaseRequestRepository } from "./repositories/request.repository";
import { DefaultRequestService } from "./services/request.service";

// The only door into the requests module. Other modules and routes import from here, never from inner folders.

export type * from "./interfaces/requests.interface";
export { REQUEST_ALLOWED_ROLES } from "./constants/requests.constants";

// POST and GET /api/requests, POST /api/requests/:id/take and /close (#391). The repository builds its
// admin client on each call, so importing this door never needs the environment.
export const requestController = createRequestController(
  new DefaultRequestService(new SupabaseRequestRepository(), auditService),
);
