import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockRating } from "@/server/mock/chatHandlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. The real
// route replaces this file (PBI-029).
export const POST = withErrorHandler(mockRating);
