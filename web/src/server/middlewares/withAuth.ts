import "server-only";
import { type AuthService, authService, type Session } from "@/server/modules/auth";
import type { Handler, RequestContext } from "./withErrorHandler";

// Rejects a request without a valid, active session. Owner: Backend 1 (PBI-015, PBI-017).
// The session comes from the auth module only (the session cookie, or a bearer token from tests and
// scripts); a role or user id sent by the browser is never read. The handler inside gets the session
// in its context.

/** The context a handler receives once withAuth has let the request through. */
export interface AuthedContext extends RequestContext {
  session: Session;
}

/** A handler that only runs for a signed-in person. */
export type AuthedHandler = (request: Request, context: AuthedContext) => Promise<Response>;

/** Built from an auth service so tests can pass a fake; routes use `withAuth` below. */
export function createWithAuth(auth: Pick<AuthService, "getSession">) {
  return function withAuth(handler: AuthedHandler): Handler {
    return async (request, context) => {
      const session = await auth.getSession(request);
      if (!session) {
        return Response.json(
          { error: "unauthenticated", requestId: context.requestId },
          { status: 401 },
        );
      }
      return handler(request, { ...context, session });
    };
  };
}

export const withAuth = createWithAuth(authService);
