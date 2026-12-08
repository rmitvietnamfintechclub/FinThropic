import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockConsent } from "@/server/mock/handlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. The real
// route replaces this file (#108).
export const POST = withErrorHandler(mockConsent);
