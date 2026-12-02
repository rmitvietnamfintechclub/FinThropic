import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockCreateUser, mockListUsers } from "@/server/mock/adminHandlers";

// TEMPORARY MOCK (server/mock), Admin only. 404 unless MOCK_AUTH_ENABLED=true outside
// production. The real route replaces this file (#105, #246).
export const GET = withErrorHandler(mockListUsers);
export const POST = withErrorHandler(mockCreateUser);
