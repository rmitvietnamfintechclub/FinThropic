import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toConsentResponseDto } from "../dtos/consent.dto";
import type { AccountsService } from "../interfaces/accounts.interface";

// Controller: HTTP in, HTTP out. POST /api/consent: the signed-in person accepts the privacy notice
// (#108). It runs inside withAuth (app/api/consent/route.ts). There is no body to read: who accepts
// comes from the session only, so nobody can accept for someone else.
export function createConsentController(service: Pick<AccountsService, "recordConsent">): {
  accept: AuthedHandler;
} {
  return {
    async accept(_request, { session }) {
      const consentAt = await service.recordConsent(session.userId);
      // The role tells the notice where to go next (the chat, or the admin area).
      return Response.json(toConsentResponseDto(consentAt, session.role), {
        headers: { "Cache-Control": "no-store" },
      });
    },
  };
}
