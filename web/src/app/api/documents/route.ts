import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockListDocuments } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { documentListController } from "@/server/modules/documents";

// GET /api/documents (#494): Admin only, 401 signed out, 403 for a Member or EBMB. While the local
// mock sign-in is on (never in production), the mock answers, since a mock session is not a Supabase
// session.
const list = withAuth(withRole(["admin"], documentListController.list));
export const GET = withErrorHandler((request, context) =>
  mockEnabled() ? mockListDocuments(request, context) : list(request, context),
);
