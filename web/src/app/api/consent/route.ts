import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { consentController } from "@/server/modules/accounts";

// POST /api/consent (#108). The signed-in person accepts the privacy notice (docs/ENDPOINTS.md).
// 200 {consentAt, role}; the first acceptance is kept. 401 unauthenticated without a session.
export const POST = withErrorHandler(withAuth(consentController.accept));
