import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toUserDto } from "../dtos/users.dto";
import {
  AccountNotFoundError,
  EmailRateLimitError,
  EmailTakenError,
  NotAdminError,
  NotInvitableError,
  OwnAccountError,
} from "../errors";
import type { AccountsService } from "../interfaces/accounts.interface";
import {
  readCreateUserRequest,
  readResendInvitationRequest,
  readUpdateUserRequest,
} from "../validators/users.validator";

/**
 * Retry-After for Supabase Auth's email limit, which counts emails per hour and does not say when the
 * next one may go. An hour is the longest the wait can be.
 */
const EMAIL_LIMIT_RETRY_AFTER_SECONDS = 3600;

// Controller: HTTP in, HTTP out. Validates, calls one service, shapes the response.
// It runs inside withAuth and withRole(["admin"]) (app/api/users/route.ts), so the session is an
// Admin's. The acting Admin comes from that session, never from the body.
export function createUsersController(
  service: Pick<
    AccountsService,
    "createAccount" | "deactivateAccount" | "reactivateAccount" | "changeRole" | "resendInvitation"
  >,
): {
  create: AuthedHandler;
  update: AuthedHandler;
  resendInvitation: AuthedHandler;
} {
  return {
    async create(request, { requestId, session }) {
      const input = await readCreateUserRequest(request);
      try {
        const account = await service.createAccount(session.userId, input);
        const user = toUserDto(account);
        return Response.json(user, { status: 201, headers: { Location: `/api/users/${user.id}` } });
      } catch (error) {
        // The email already has an account: 409 conflict (docs/ENDPOINTS.md, Shared conventions).
        if (error instanceof EmailTakenError) {
          return Response.json({ error: "conflict", requestId }, { status: 409 });
        }
        throw error;
      }
    },

    // PATCH /api/users/:id with {status: "deactivated"} (#106), {status: "active"} (#237) or {role} (#496).
    async update(request, { requestId, session }) {
      const { userId, change } = await readUpdateUserRequest(request);
      try {
        const account =
          "role" in change
            ? await service.changeRole(session.userId, userId, change.role)
            : change.status === "active"
              ? await service.reactivateAccount(session.userId, userId)
              : await service.deactivateAccount(session.userId, userId);
        return Response.json(toUserDto(account));
      } catch (error) {
        if (error instanceof AccountNotFoundError) {
          return Response.json({ error: "not_found", requestId }, { status: 404 });
        }
        // An Admin may not change their own role or status: 409 conflict (docs/ENDPOINTS.md).
        if (error instanceof OwnAccountError) {
          return Response.json({ error: "conflict", requestId }, { status: 409 });
        }
        // The session said Admin, but the database found they no longer are.
        if (error instanceof NotAdminError) {
          return Response.json({ error: "forbidden", requestId }, { status: 403 });
        }
        throw error;
      }
    },

    // POST /api/users/:id/invitation (#236): 204 with no body once Supabase Auth has sent the email.
    async resendInvitation(request, { requestId, session }) {
      const userId = readResendInvitationRequest(request);
      try {
        await service.resendInvitation(session.userId, userId);
        return new Response(null, { status: 204 });
      } catch (error) {
        if (error instanceof AccountNotFoundError) {
          return Response.json({ error: "not_found", requestId }, { status: 404 });
        }
        // Accepted already, or deactivated: 409 conflict (docs/ENDPOINTS.md).
        if (error instanceof NotInvitableError) {
          return Response.json({ error: "conflict", requestId }, { status: 409 });
        }
        if (error instanceof EmailRateLimitError) {
          return Response.json(
            { error: "rate_limited", requestId },
            { status: 429, headers: { "Retry-After": String(EMAIL_LIMIT_RETRY_AFTER_SECONDS) } },
          );
        }
        throw error;
      }
    },
  };
}
