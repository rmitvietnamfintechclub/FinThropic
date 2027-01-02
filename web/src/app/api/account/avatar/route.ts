import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { ownAccountController } from "@/server/modules/accounts";

// POST and DELETE /api/account/avatar (#365). The signed-in person saves or removes their own profile
// picture (docs/ENDPOINTS.md). 400 for anything that is not a small JPEG, PNG or WebP, 401 without a
// session.
export const POST = withErrorHandler(withAuth(ownAccountController.saveAvatar));
export const DELETE = withErrorHandler(withAuth(ownAccountController.removeAvatar));
