import { signInRequestDtoSchema } from "@/contracts/auth.dto";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { clientIp, type RateLimitRule, withRateLimit } from "@/server/middlewares/withRateLimit";
import { mockEnabled } from "@/server/mock/config";
import { mockSignIn } from "@/server/mock/handlers";
import { authController, SIGN_IN_LIMITS } from "@/server/modules/auth";

// POST /api/auth/sign-in (#107). Anyone may call it; the attempts are limited.
// 200 {role} with the session cookie, 400 invalid_request, 401 unauthenticated (wrong email or
// password), 403 forbidden (right password, deactivated account), 429 rate_limited, 500.

/** The email of a well-formed body, lowercased, or null. Reads a clone: the controller needs the body. */
async function emailOf(request: Request): Promise<string | null> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);
  const parsed = signInRequestDtoSchema.safeParse(body);
  return parsed.success ? parsed.data.email.toLowerCase() : null;
}

const limits: RateLimitRule[] = [
  {
    name: "sign-in:ip+email",
    ...SIGN_IN_LIMITS.perIpAndEmail,
    // A malformed body has no email: it still counts against the IP rule below.
    key: async (request) => {
      const email = await emailOf(request);
      return email ? `${clientIp(request)}|${email}` : null;
    },
  },
  { name: "sign-in:ip", ...SIGN_IN_LIMITS.perIp, key: clientIp },
];

const signIn = withRateLimit(limits, authController.signIn, {
  refundWhen: (response) => response.ok,
});

// TEMPORARY (ADR 0020): with MOCK_AUTH_ENABLED=true outside production, the mock answers instead, so
// the screens keep working without Supabase. Off, the default and always in production: the real one.
export const POST = withErrorHandler((request, context) =>
  mockEnabled() ? mockSignIn(request, context) : signIn(request, context),
);
