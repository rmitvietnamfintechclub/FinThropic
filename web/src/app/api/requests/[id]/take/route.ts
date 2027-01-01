import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { requestController } from "@/server/modules/requests";

// Route: a thin file. POST /api/requests/:id/take: an Admin takes an open request; if another Admin
// took it first, 409 already_taken with their name (#391, AC3; docs/ENDPOINTS.md).
export const POST = withErrorHandler(withAuth(withRole(["admin"], requestController.take)));
