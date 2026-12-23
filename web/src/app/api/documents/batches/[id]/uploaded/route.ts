import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockBatchUploaded } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { indexingController } from "@/server/modules/documents";

// POST /api/documents/batches/:id/uploaded (#129): the files are in Storage, so index them. Admin only.
const uploaded = withAuth(withRole(["admin"], indexingController.uploaded));

// While the local mock sign-in is on (never in production), the mock answers, since a mock session is
// not a Supabase session.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockBatchUploaded(request, context) : uploaded(request, context),
);
