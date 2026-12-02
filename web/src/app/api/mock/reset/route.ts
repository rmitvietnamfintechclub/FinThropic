import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockReset } from "@/server/mock/handlers";

// TEMPORARY MOCK (server/mock): open /api/mock/reset to sign out and forget accepted notices.
export const GET = withErrorHandler(mockReset);
