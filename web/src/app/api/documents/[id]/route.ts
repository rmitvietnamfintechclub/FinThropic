import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockDeleteDocument, mockUpdateDocument } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { documentLevelController, documentRemovalController } from "@/server/modules/documents";

// While the local mock sign-in is on (never in production), the mock answers both, since a mock session
// is not a Supabase session.

// PATCH /api/documents/:id (PBI-022.2, #133): Admin only, changes who may read the document. 200 with
// the document, 404 when there is none, 401 signed out, 403 for a Member or EBMB.
const update = withAuth(withRole(["admin"], documentLevelController.update));
export const PATCH = withErrorHandler((request, context) =>
  mockEnabled() ? mockUpdateDocument(request, context) : update(request, context),
);

// DELETE /api/documents/:id (PBI-022.1, #132): Admin only. 204 when deleted, 404 when there is no
// such document, 401 signed out, 403 for a Member or EBMB.
const remove = withAuth(withRole(["admin"], documentRemovalController.remove));
export const DELETE = withErrorHandler((request, context) =>
  mockEnabled() ? mockDeleteDocument(request, context) : remove(request, context),
);
