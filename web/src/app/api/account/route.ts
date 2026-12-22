import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockGetAccount, mockUpdateAccount } from "@/server/mock/accountHandlers";
import { mockEnabled } from "@/server/mock/config";
import { ownAccountController } from "@/server/modules/accounts";

// GET and PATCH /api/account (#364). The signed-in person reads and renames their own account
// (docs/ENDPOINTS.md). 401 unauthenticated without a session.
const read = withAuth(ownAccountController.read);
const rename = withAuth(ownAccountController.rename);

// TEMPORARY (ADR 0020): with MOCK_AUTH_ENABLED=true outside production, the mock answers instead, as
// for consent: the real routes cannot read the mock sign-in's cookie. #366 removes the mock.
// Off, the default and always in production: the real ones.
export const GET = withErrorHandler((request, context) =>
  mockEnabled() ? mockGetAccount(request, context) : read(request, context),
);
export const PATCH = withErrorHandler((request, context) =>
  mockEnabled() ? mockUpdateAccount(request, context) : rename(request, context),
);
