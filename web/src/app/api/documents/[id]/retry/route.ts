import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { indexingController } from "@/server/modules/documents";

// POST /api/documents/:id/retry (#130): index one failed document again. Admin only.
export const POST = withErrorHandler(withAuth(withRole(["admin"], indexingController.retry)));
