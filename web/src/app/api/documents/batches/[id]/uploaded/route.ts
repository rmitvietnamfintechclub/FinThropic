import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { indexingController } from "@/server/modules/documents";

// POST /api/documents/batches/:id/uploaded (#129): the files are in Storage, so index them. Admin only.
export const POST = withErrorHandler(withAuth(withRole(["admin"], indexingController.uploaded)));
