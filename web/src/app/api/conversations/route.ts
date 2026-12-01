import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockListConversations } from "@/server/mock/chatHandlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. The real
// route replaces this file (PBI-029).
export const GET = withErrorHandler(mockListConversations);
