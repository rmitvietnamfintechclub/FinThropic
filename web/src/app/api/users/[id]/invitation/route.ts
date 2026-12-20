import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { usersController } from "@/server/modules/accounts";

// Route: a thin file. POST /api/users/:id/invitation: an Admin emails the invitation again to someone
// who never accepted it (PBI-015.4, docs/ENDPOINTS.md). Signed out: 401. Member or EBMB: 403, and
// nothing is sent.
export const POST = withErrorHandler(
  withAuth(withRole(["admin"], usersController.resendInvitation)),
);
