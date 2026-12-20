import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockEnabled } from "@/server/mock/config";
import { mockCreateBatch } from "@/server/mock/adminHandlers";
import { uploadController } from "@/server/modules/documents";

// Route: POST /api/documents/batches (PBI-021.1, #128). An Admin sends names and sizes; the reply
// holds one signed Storage URL per file and the rows start as `uploading`. Signed out: 401.
// Member or EBMB: 403, and nothing is written (AC4).
const createBatch = withAuth(withRole(["admin"], uploadController.createBatch));

// TEMPORARY: while the local mock sign-in is on (never in production), the mock answers, since a
// mock session is not a Supabase session.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockCreateBatch(request, context) : createBatch(request, context),
);
