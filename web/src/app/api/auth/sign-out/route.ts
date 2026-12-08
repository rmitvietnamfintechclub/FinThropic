import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockEnabled } from "@/server/mock/config";
import { mockSignOut } from "@/server/mock/handlers";
import { authController } from "@/server/modules/auth";

// POST /api/auth/sign-out (#107). Always 204, and the session cookie is removed. Not behind withAuth,
// so a session that has already expired can still clear its cookie.

// TEMPORARY (ADR 0020): with MOCK_AUTH_ENABLED=true outside production, the mock answers instead.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockSignOut(request, context) : authController.signOut(request, context),
);
