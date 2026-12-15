import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import {
  mockDeleteConversation,
  mockGetConversation,
  mockOr,
  mockRenameConversation,
} from "@/server/mock/chatHandlers";
import { CHAT_ALLOWED_ROLES, conversationController } from "@/server/modules/chat";

// Route: a thin file. Open, rename or delete one of the caller's own conversations (#401,
// docs/ENDPOINTS.md). Signed out: 401. Someone else's conversation: 404, like one that does not exist.
// TEMPORARY: while the local chat mock is on (never in production), the mock history answers instead,
// since the mock chat keeps its conversations in memory (server/mock).
const signedIn = (handler: typeof conversationController.open) =>
  withAuth(withRole(CHAT_ALLOWED_ROLES, handler));

export const GET = withErrorHandler(
  mockOr(mockGetConversation, signedIn(conversationController.open)),
);
export const PATCH = withErrorHandler(
  mockOr(mockRenameConversation, signedIn(conversationController.rename)),
);
export const DELETE = withErrorHandler(
  mockOr(mockDeleteConversation, signedIn(conversationController.remove)),
);
