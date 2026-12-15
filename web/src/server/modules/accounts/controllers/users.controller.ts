import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toUserDto } from "../dtos/users.dto";
import { AccountNotFoundError, EmailTakenError, NotAdminError, OwnAccountError } from "../errors";
import type { AccountsService } from "../interfaces/accounts.interface";
import { readCreateUserRequest, readDeactivateUserRequest } from "../validators/users.validator";

// Controller: HTTP in, HTTP out. Validates, calls one service, shapes the response.
// It runs inside withAuth and withRole(["admin"]) (app/api/users/route.ts), so the session is an
// Admin's. The acting Admin comes from that session, never from the body.
export function createUsersController(
  service: Pick<AccountsService, "createAccount" | "deactivateAccount">,
): {
  create: AuthedHandler;
  deactivate: AuthedHandler;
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

    // PATCH /api/users/:id with {status: "deactivated"} (#106).
    async deactivate(request, { requestId, session }) {
      const userId = await readDeactivateUserRequest(request);
      try {
        const account = await service.deactivateAccount(session.userId, userId);
        return Response.json(toUserDto(account));
      } catch (error) {
        if (error instanceof AccountNotFoundError) {
          return Response.json({ error: "not_found", requestId }, { status: 404 });
        }
        // An Admin may not deactivate themselves: 409 conflict (docs/ENDPOINTS.md).
        if (error instanceof OwnAccountError) {
          return Response.json({ error: "conflict", requestId }, { status: 409 });
        }
        // The session said Admin, but the database found them deactivated a moment ago.
        if (error instanceof NotAdminError) {
          return Response.json({ error: "forbidden", requestId }, { status: 403 });
        }
        throw error;
      }
    },
  };
}
