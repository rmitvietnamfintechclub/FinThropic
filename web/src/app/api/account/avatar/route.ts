import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockRemoveAvatar, mockSaveAvatar } from "@/server/mock/accountHandlers";
import { mockEnabled } from "@/server/mock/config";
import { ownAccountController } from "@/server/modules/accounts";

// POST and DELETE /api/account/avatar (#365). The signed-in person saves or removes their own profile
// picture (docs/ENDPOINTS.md). 400 for anything that is not a small JPEG, PNG or WebP, 401 without a
// session.
const save = withAuth(ownAccountController.saveAvatar);
const remove = withAuth(ownAccountController.removeAvatar);

// TEMPORARY (ADR 0020): with MOCK_AUTH_ENABLED=true outside production, the mock answers instead, as
// in ../route.ts. #366 removes it.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockSaveAvatar(request, context) : save(request, context),
);
export const DELETE = withErrorHandler((request, context) =>
  mockEnabled() ? mockRemoveAvatar(request, context) : remove(request, context),
);
