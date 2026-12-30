import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { rosterController } from "@/server/modules/accounts";

// POST /api/users/import/preview (#497): Admin only, 401 signed out, 403 for a Member or EBMB. Creates
// nothing.
export const POST = withErrorHandler(withAuth(withRole(["admin"], rosterController.preview)));
