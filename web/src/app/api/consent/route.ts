import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockEnabled } from "@/server/mock/config";
import { mockConsent } from "@/server/mock/handlers";
import { consentController } from "@/server/modules/accounts";

// POST /api/consent (#108). The signed-in person accepts the privacy notice (docs/ENDPOINTS.md).
// 200 {consentAt, role}; the first acceptance is kept. 401 unauthenticated without a session.
const accept = withAuth(consentController.accept);

// TEMPORARY (ADR 0020): with MOCK_AUTH_ENABLED=true outside production, the mock answers instead, as
// for sign-in: the mock signs people in with its own cookie, which the real route cannot read.
// Off, the default and always in production: the real one.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockConsent(request, context) : accept(request, context),
);
