import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockGetAccount, mockUpdateAccount } from "@/server/mock/accountHandlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. These
// routes are proposals: nothing in the plan builds them yet.
export const GET = withErrorHandler(mockGetAccount);
export const PATCH = withErrorHandler(mockUpdateAccount);
