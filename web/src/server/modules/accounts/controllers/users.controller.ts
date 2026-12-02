import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toUserDto } from "../dtos/users.dto";
import { EmailTakenError } from "../errors";
import type { AccountsService } from "../interfaces/accounts.interface";
import { readCreateUserRequest } from "../validators/users.validator";

// Controller: HTTP in, HTTP out. Validates, calls one service, shapes the response.
// It runs inside withAuth and withRole(["admin"]) (app/api/users/route.ts), so the session is an
// Admin's. The acting Admin comes from that session, never from the body.
export function createUsersController(service: Pick<AccountsService, "createAccount">): {
  create: AuthedHandler;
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
  };
}
