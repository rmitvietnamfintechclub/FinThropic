import "server-only";
import type { AuthedHandler } from "./withAuth";

// Refuses the route until the person has accepted the privacy notice (#108, AC2). Owner: Backend 1.
// It sits inside withAuth (and withRole), so the session is already checked:
// withErrorHandler(withAuth(withRole([...], withConsent(controller)))).
// It reads the consent time getSession put on the session, so it costs no query of its own. A session
// without one (null, or not set at all) is refused: the check fails closed.
// The screens know the answer: on 403 consent_required the chat goes to /consent.
export function withConsent(handler: AuthedHandler): AuthedHandler {
  return async (request, context) => {
    if (!context.session.consentAt) {
      return Response.json(
        { error: "consent_required", requestId: context.requestId },
        { status: 403 },
      );
    }
    return handler(request, context);
  };
}
