import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { authController } from "@/server/modules/auth";

// POST /api/auth/sign-out (#107). Always 204, and the session cookie is removed. Not behind withAuth,
// so a session that has already expired can still clear its cookie.
export const POST = withErrorHandler(authController.signOut);
