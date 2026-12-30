import { withAuth } from "@/server/middlewares/withAuth";
import { withConsent } from "@/server/middlewares/withConsent";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { CHAT_ALLOWED_ROLES, chatController, withChatApiEnabled } from "@/server/modules/chat";

// Route: a thin file. POST /api/chat asks a question and streams the answer as application/x-ndjson
// (`delta` lines then `done`, #405) or returns JSON for a fallback reply (docs/ENDPOINTS.md).
// Protected by withAuth and withRole (PBI-017.1 #110), and withConsent: 403 consent_required until the
// person accepts the privacy notice (#108). Still gated by CHAT_API_ENABLED until the club turns it on.
export const POST = withErrorHandler(
  withChatApiEnabled(withAuth(withRole(CHAT_ALLOWED_ROLES, withConsent(chatController)))),
);
