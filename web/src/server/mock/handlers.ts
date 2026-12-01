import "server-only";
import { consentResponseDtoSchema } from "@/contracts/accounts.dto";
import { signInRequestDtoSchema, signInResponseDtoSchema } from "@/contracts/auth.dto";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { passwordOf, resetMockAccounts } from "./accountStore";
import { adminState, resetMockAdmin } from "./adminStore";
import { resetMockChat } from "./chatStore";
import { mockAccounts, mockEnabled } from "./config";
import {
  CONSENT_COOKIE,
  SESSION_COOKIE,
  clearCookie,
  consentedEmails,
  sessionAccount,
  setCookie,
} from "./session";

// The mock routes. Their answers are parsed with the same contracts the screens use, so the mock
// cannot drift from what the real routes are expected to send. Nothing here logs a credential.

/** Switched off, every mock route looks like it does not exist. */
const onlyWhenEnabled =
  (handler: Handler): Handler =>
  async (request, context) =>
    mockEnabled()
      ? handler(request, context)
      : Response.json({ error: "not_found", requestId: context.requestId }, { status: 404 });

// For now, every sign-in forgets the earlier acceptance, so the privacy notice shows again each
// time (Frontend 3, 1 December). Change to false to show it only until it has been accepted.
export const ASK_CONSENT_ON_EVERY_SIGN_IN = true;

const refuse = (requestId: string) =>
  Response.json({ error: "unauthenticated", requestId }, { status: 401 });

export const mockSignIn = onlyWhenEnabled(async (request, { requestId }) => {
  // A bad body throws a ZodError, which withErrorHandler turns into 400 invalid_request.
  const input = signInRequestDtoSchema.parse(await request.json().catch(() => undefined));
  const account = mockAccounts().find(
    (candidate) =>
      candidate.email === input.email.toLowerCase() && passwordOf(candidate) === input.password,
  );
  // The same answer for an unknown email and a wrong password.
  if (!account) return refuse(requestId);
  // Deactivated on the accounts screen: the sign-in page has its own message for 403.
  const deactivated = adminState().users.some(
    (user) => user.email === account.email && user.status === "deactivated",
  );
  if (deactivated) return Response.json({ error: "forbidden", requestId }, { status: 403 });
  const headers = new Headers({ "Set-Cookie": setCookie(SESSION_COOKIE, account.email) });
  if (ASK_CONSENT_ON_EVERY_SIGN_IN) headers.append("Set-Cookie", clearCookie(CONSENT_COOKIE));
  return Response.json(signInResponseDtoSchema.parse({ role: account.role }), { headers });
});

export const mockSignOut = onlyWhenEnabled(
  async () =>
    new Response(null, { status: 204, headers: { "Set-Cookie": clearCookie(SESSION_COOKIE) } }),
);

export const mockConsent = onlyWhenEnabled(async (request, { requestId }) => {
  const cookies = request.headers.get("cookie");
  const account = sessionAccount(cookies);
  if (!account) return refuse(requestId);
  const accepted = [...new Set([...consentedEmails(cookies), account.email])];
  return Response.json(
    consentResponseDtoSchema.parse({ consentAt: new Date().toISOString(), role: account.role }),
    { headers: { "Set-Cookie": setCookie(CONSENT_COOKIE, accepted) } },
  );
});

/** Open in the browser to start again: signed out, with nothing accepted. */
export const mockReset = onlyWhenEnabled(async () => {
  resetMockChat();
  resetMockAccounts();
  resetMockAdmin();
  const headers = new Headers({ Location: "/sign-in" });
  headers.append("Set-Cookie", clearCookie(SESSION_COOKIE));
  headers.append("Set-Cookie", clearCookie(CONSENT_COOKIE));
  return new Response(null, { status: 303, headers });
});
