import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockBatchStatus } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { indexingController } from "@/server/modules/documents";

// GET /api/documents/batches/:id (#129): how far each file of the batch is. Admin only.
const status = withAuth(withRole(["admin"], indexingController.status));

// While the local mock sign-in is on (never in production), the mock answers, since a mock session is
// not a Supabase session.
export const GET = withErrorHandler((request, context) =>
  mockEnabled() ? mockBatchStatus(request, context) : status(request, context),
);
