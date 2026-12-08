import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockRetryDocument } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#130).
export const POST = withErrorHandler(mockRetryDocument);
