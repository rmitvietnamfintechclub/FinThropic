import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockRosterSave } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { rosterController } from "@/server/modules/accounts";

/** Seconds. Longer than ROSTER_TIME_BUDGET_MS, so the import stops by itself and says what is left. */
export const maxDuration = 60;

// POST /api/users/import (#497): Admin only, 401 signed out, 403 for a Member or EBMB. While the local
// mock sign-in is on (never in production), the mock answers, since a mock session is not a Supabase
// session.
const save = withAuth(withRole(["admin"], rosterController.save));
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockRosterSave(request, context) : save(request, context),
);
