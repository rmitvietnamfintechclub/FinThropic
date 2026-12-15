import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { usersController } from "@/server/modules/accounts";

// Route: a thin file. PATCH /api/users/:id with {status: "deactivated"}: an Admin deactivates an
// account and the person's sessions end at once (PBI-015.2, docs/ENDPOINTS.md). Signed out: 401.
// Member or EBMB: 403, and nothing changes. #237 adds reactivation here.
export const PATCH = withErrorHandler(withAuth(withRole(["admin"], usersController.deactivate)));
