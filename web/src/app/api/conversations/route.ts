import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { CHAT_ALLOWED_ROLES, conversationController } from "@/server/modules/chat";

// Route: a thin file. GET /api/conversations lists the caller's own conversations, newest first
// (#401, docs/ENDPOINTS.md). Signed out: 401.
export const GET = withErrorHandler(
  withAuth(withRole(CHAT_ALLOWED_ROLES, conversationController.list)),
);
