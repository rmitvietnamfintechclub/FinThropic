import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockListConversations, mockOr } from "@/server/mock/chatHandlers";
import { CHAT_ALLOWED_ROLES, conversationController } from "@/server/modules/chat";

// Route: a thin file. GET /api/conversations lists the caller's own conversations, newest first
// (#401, docs/ENDPOINTS.md). Signed out: 401.
// TEMPORARY: while the local chat mock is on (never in production), the mock history answers instead,
// since the mock chat keeps its conversations in memory (server/mock).
export const GET = withErrorHandler(
  mockOr(
    mockListConversations,
    withAuth(withRole(CHAT_ALLOWED_ROLES, conversationController.list)),
  ),
);
