import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockDeleteDocument, mockUpdateDocument } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#132, #133).
export const PATCH = withErrorHandler(mockUpdateDocument);
export const DELETE = withErrorHandler(mockDeleteDocument);
