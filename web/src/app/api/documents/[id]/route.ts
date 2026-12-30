import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { documentLevelController, documentRemovalController } from "@/server/modules/documents";

// PATCH /api/documents/:id (PBI-022.2, #133): Admin only, changes who may read the document. 200 with
// the document, 404 when there is none, 401 signed out, 403 for a Member or EBMB.
export const PATCH = withErrorHandler(
  withAuth(withRole(["admin"], documentLevelController.update)),
);

// DELETE /api/documents/:id (PBI-022.1, #132): Admin only. 204 when deleted, 404 when there is no
// such document, 401 signed out, 403 for a Member or EBMB.
export const DELETE = withErrorHandler(
  withAuth(withRole(["admin"], documentRemovalController.remove)),
);
