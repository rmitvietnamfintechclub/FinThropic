import { withAuth } from "@/server/middlewares/withAuth";
import { withConsent } from "@/server/middlewares/withConsent";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockOr, mockRating } from "@/server/mock/chatHandlers";
import { CHAT_ALLOWED_ROLES, conversationController } from "@/server/modules/chat";

// Route: a thin file. POST /api/ratings saves a thumbs up or down on one of the caller's own answers
// (#495, docs/ENDPOINTS.md). Signed out: 401. Someone else's answer: 404, like one that does not exist.
// TEMPORARY: while the local chat mock is on (never in production), it answers instead (server/mock).
export const POST = withErrorHandler(
  mockOr(
    mockRating,
    withAuth(withRole(CHAT_ALLOWED_ROLES, withConsent(conversationController.rate))),
  ),
);
