import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { auditController } from "@/server/modules/audit";

// Route: a thin file. GET /api/audit: the audit log, newest first, for Admins only (PBI-022.3,
// docs/ENDPOINTS.md). Signed out: 401. Member or EBMB: 403, and the log is not read.
export const GET = withErrorHandler(withAuth(withRole(["admin"], auditController.list)));
