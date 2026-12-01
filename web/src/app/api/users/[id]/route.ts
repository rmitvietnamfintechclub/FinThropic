import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockUpdateUser } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#106, #237).
export const PATCH = withErrorHandler(mockUpdateUser);
