import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRateLimit } from "@/server/middlewares/withRateLimit";
import { CHANGE_PASSWORD_LIMIT, ownPasswordController } from "@/server/modules/auth";

// POST /api/account/password (#363). The signed-in person changes their own password: 204, and every
// other session of the account ends. 400 for a wrong current password or a new one that is not
// accepted, 401 without a session, 429 rate_limited per account.
const change = withAuth((request, context) =>
  withRateLimit(
    [{ name: "change-password", ...CHANGE_PASSWORD_LIMIT, key: () => context.session.userId }],
    () => ownPasswordController.change(request, context),
    { refundWhen: (response) => response.ok },
  )(request, context),
);

export const POST = withErrorHandler(change);
