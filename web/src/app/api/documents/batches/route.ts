import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockCreateBatch } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#128).
export const POST = withErrorHandler(mockCreateBatch);
