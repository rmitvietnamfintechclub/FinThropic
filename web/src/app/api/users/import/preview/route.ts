import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockRosterPreview } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { rosterController } from "@/server/modules/accounts";

// POST /api/users/import/preview (#497): Admin only, 401 signed out, 403 for a Member or EBMB. Creates
// nothing. While the local mock sign-in is on (never in production), the mock answers, since a mock
// session is not a Supabase session.
const preview = withAuth(withRole(["admin"], rosterController.preview));
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockRosterPreview(request, context) : preview(request, context),
);
