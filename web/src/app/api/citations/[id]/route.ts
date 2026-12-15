import { withAuth } from "@/server/middlewares/withAuth";
import { withConsent } from "@/server/middlewares/withConsent";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { mockCitation, mockOr } from "@/server/mock/chatHandlers";
import { CITATION_ALLOWED_ROLES, citationController } from "@/server/modules/documents";

// Route: GET /api/citations/:id re-checks the signed-in caller's live access on every open (#112). A
// passage is part of using the chat, so it needs the privacy notice accepted too (#108): 403
// consent_required.
// TEMPORARY: while the local chat mock is on (never in production), mockCitation answers instead.
export const GET = withErrorHandler(
  mockOr(mockCitation, withAuth(withRole(CITATION_ALLOWED_ROLES, withConsent(citationController)))),
);
