import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { clientIp, withRateLimit } from "@/server/middlewares/withRateLimit";
import { passwordController, SET_PASSWORD_LIMITS } from "@/server/modules/auth";

// POST /api/auth/set-password (#238). Anyone with a link from a reset or invitation email; the
// attempts are limited. 204 with no body, after which every session of the account has ended.
// 400 invalid_request, 401 unauthenticated for a link that has expired, was used or was never
// sent, 429 rate_limited, 500.

export const POST = withErrorHandler(
  withRateLimit(
    [{ name: "set-password:ip", ...SET_PASSWORD_LIMITS.perIp, key: clientIp }],
    passwordController.setPassword,
  ),
);
