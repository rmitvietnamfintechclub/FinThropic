import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { ownAccountController } from "@/server/modules/accounts";

// GET /api/account/avatar/:id (#365): the signed-in person's own picture, for the <img> on their
// screen. 401 without a session; 404 for anybody else's id, and when there is no picture.
export const GET = withErrorHandler(withAuth(ownAccountController.showAvatar));
