import { withAuth } from "@/server/middlewares/withAuth";
import { withConsent } from "@/server/middlewares/withConsent";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { REQUEST_ALLOWED_ROLES, requestController } from "@/server/modules/requests";

// Route: a thin file (#391, docs/ENDPOINTS.md). POST /api/requests sends a request for a missing
// document from one of the caller's own chat answers; like the chat, it needs the privacy notice
// accepted. GET /api/requests lists them: an Admin every request, anyone else their own.
export const POST = withErrorHandler(
  withAuth(withRole(REQUEST_ALLOWED_ROLES, withConsent(requestController.send))),
);

export const GET = withErrorHandler(
  withAuth(withRole(REQUEST_ALLOWED_ROLES, requestController.list)),
);
