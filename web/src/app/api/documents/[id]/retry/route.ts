import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockRetryDocument } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { indexingController } from "@/server/modules/documents";

// POST /api/documents/:id/retry (#130): index one failed document again. Admin only.
const retry = withAuth(withRole(["admin"], indexingController.retry));

// While the local mock sign-in is on (never in production), the mock answers, since a mock session is
// not a Supabase session.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockRetryDocument(request, context) : retry(request, context),
);
