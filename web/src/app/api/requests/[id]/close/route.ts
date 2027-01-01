import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { requestController } from "@/server/modules/requests";

// Route: a thin file. POST /api/requests/:id/close: the Admin who took the request closes it with a
// document and a reason, or rejects it with a reason (#391; docs/ENDPOINTS.md).
export const POST = withErrorHandler(withAuth(withRole(["admin"], requestController.close)));
