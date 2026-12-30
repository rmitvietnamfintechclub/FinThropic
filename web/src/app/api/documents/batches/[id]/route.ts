import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { indexingController } from "@/server/modules/documents";

// GET /api/documents/batches/:id (#129): how far each file of the batch is. Admin only.
export const GET = withErrorHandler(withAuth(withRole(["admin"], indexingController.status)));
