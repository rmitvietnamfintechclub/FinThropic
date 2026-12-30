import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { documentListController } from "@/server/modules/documents";

// GET /api/documents (#494): Admin only, 401 signed out, 403 for a Member or EBMB.
export const GET = withErrorHandler(withAuth(withRole(["admin"], documentListController.list)));
