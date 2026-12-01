import "server-only";
import type { Role } from "@/server/modules/auth";
import type { AuthedHandler } from "./withAuth";

// Allows the route only for the listed roles. Owner: Backend 1 (PBI-017, PBI-018).
// It sits inside withAuth, so the session is already checked: withErrorHandler(withAuth(withRole([...], controller))).
// The type makes it impossible to use without withAuth. Every route that uses it needs a permission test:
// who may call it, who may not.
export function withRole(allowed: Role[], handler: AuthedHandler): AuthedHandler {
  return async (request, context) => {
    if (!allowed.includes(context.session.role)) {
      return Response.json({ error: "forbidden", requestId: context.requestId }, { status: 403 });
    }
    return handler(request, context);
  };
}
