import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { uploadController } from "@/server/modules/documents";

// Route: POST /api/documents/batches (PBI-021.1, #128). An Admin sends names and sizes; the reply
// holds one signed Storage URL per file and the rows start as `uploading`. Signed out: 401.
// Member or EBMB: 403, and nothing is written (AC4).
export const POST = withErrorHandler(withAuth(withRole(["admin"], uploadController.createBatch)));
