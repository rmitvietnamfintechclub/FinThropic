import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { CHAT_ALLOWED_ROLES, conversationController } from "@/server/modules/chat";

// Route: a thin file. Open, rename or delete one of the caller's own conversations (#401,
// docs/ENDPOINTS.md). Signed out: 401. Someone else's conversation: 404, like one that does not exist.
const signedIn = (handler: typeof conversationController.open) =>
  withAuth(withRole(CHAT_ALLOWED_ROLES, handler));

export const GET = withErrorHandler(signedIn(conversationController.open));
export const PATCH = withErrorHandler(signedIn(conversationController.rename));
export const DELETE = withErrorHandler(signedIn(conversationController.remove));
