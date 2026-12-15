import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockChat, mockOr } from "@/server/mock/chatHandlers";
import { CHAT_ALLOWED_ROLES, chatController, withChatApiEnabled } from "@/server/modules/chat";

// Route: a thin file. POST /api/chat asks a question and streams the answer as application/x-ndjson
// (`delta` lines then `done`, #405) or returns JSON for a fallback reply (docs/ENDPOINTS.md).
// Protected by withAuth and withRole (PBI-017.1 #110); still gated by CHAT_API_ENABLED until consent
// (#108) and rate limiting (#107) land.
// TEMPORARY: while the local mock is on (never in production), it answers instead (server/mock).
export const POST = withErrorHandler(
  mockOr(mockChat, withChatApiEnabled(withAuth(withRole(CHAT_ALLOWED_ROLES, chatController)))),
);
