import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockSignIn } from "@/server/mock/handlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. The real
// route replaces this file (#107).
export const POST = withErrorHandler(mockSignIn);
