import { forgotPasswordRequestDtoSchema } from "@/contracts/auth.dto";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { clientIp, type RateLimitRule, withRateLimit } from "@/server/middlewares/withRateLimit";
import { FORGOT_PASSWORD_LIMITS, passwordController } from "@/server/modules/auth";

// POST /api/auth/forgot-password (#238). Anyone may call it; the requests are limited.
// 202 with no body whether or not the email has an account, 400 invalid_request, 429 rate_limited,
// 500 when Supabase Auth cannot be reached.

/** The email of a well-formed body, lowercased, or null. Reads a clone: the controller needs the body. */
async function emailOf(request: Request): Promise<string | null> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);
  const parsed = forgotPasswordRequestDtoSchema.safeParse(body);
  return parsed.success ? parsed.data.email.toLowerCase() : null;
}

const limits: RateLimitRule[] = [
  {
    name: "forgot-password:ip+email",
    ...FORGOT_PASSWORD_LIMITS.perIpAndEmail,
    // A malformed body has no email: it still counts against the IP rule below.
    key: async (request) => {
      const email = await emailOf(request);
      return email ? `${clientIp(request)}|${email}` : null;
    },
  },
  { name: "forgot-password:ip", ...FORGOT_PASSWORD_LIMITS.perIp, key: clientIp },
];

export const POST = withErrorHandler(withRateLimit(limits, passwordController.forgotPassword));
