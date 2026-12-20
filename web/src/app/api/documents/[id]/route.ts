import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockDeleteDocument, mockUpdateDocument } from "@/server/mock/adminHandlers";
import { mockEnabled } from "@/server/mock/config";
import { documentRemovalController } from "@/server/modules/documents";

// PATCH (reclassify) is still the TEMPORARY MOCK (server/mock), Admin only, 404 unless
// MOCK_AUTH_ENABLED=true outside production. The real one comes with #133.
export const PATCH = withErrorHandler(mockUpdateDocument);

// DELETE /api/documents/:id (PBI-022.1, #132): Admin only. 204 when deleted, 404 when there is no
// such document, 401 signed out, 403 for a Member or EBMB. While the local mock sign-in is on (never
// in production), the mock answers, since a mock session is not a Supabase session.
const remove = withAuth(withRole(["admin"], documentRemovalController.remove));
export const DELETE = withErrorHandler((request, context) =>
  mockEnabled() ? mockDeleteDocument(request, context) : remove(request, context),
);
