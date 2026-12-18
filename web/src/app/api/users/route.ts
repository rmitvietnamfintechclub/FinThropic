import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { userListController, usersController } from "@/server/modules/accounts";

// Route: a thin file. POST /api/users: an Admin creates an account and the person gets an invitation
// email (PBI-015.1, docs/ENDPOINTS.md). Signed out: 401. Member or EBMB: 403, and no account is made.
export const POST = withErrorHandler(withAuth(withRole(["admin"], usersController.create)));

// GET /api/users: the account list on the Admin screen, filtered and paged (PBI-015.6, #246).
// Signed out: 401. Member or EBMB: 403.
export const GET = withErrorHandler(withAuth(withRole(["admin"], userListController.list)));
