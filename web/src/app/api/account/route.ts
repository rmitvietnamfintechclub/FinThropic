import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { ownAccountController } from "@/server/modules/accounts";

// GET and PATCH /api/account (#364). The signed-in person reads and renames their own account
// (docs/ENDPOINTS.md). 401 unauthenticated without a session.
export const GET = withErrorHandler(withAuth(ownAccountController.read));
export const PATCH = withErrorHandler(withAuth(ownAccountController.rename));
