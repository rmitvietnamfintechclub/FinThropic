import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockBatchUploaded } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#129).
export const POST = withErrorHandler(mockBatchUploaded);
