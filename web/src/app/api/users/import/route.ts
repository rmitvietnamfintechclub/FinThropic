import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { rosterController } from "@/server/modules/accounts";

/** Seconds. Longer than ROSTER_TIME_BUDGET_MS, so the import stops by itself and says what is left. */
export const maxDuration = 60;

// POST /api/users/import (#497): Admin only, 401 signed out, 403 for a Member or EBMB.
export const POST = withErrorHandler(withAuth(withRole(["admin"], rosterController.save)));
