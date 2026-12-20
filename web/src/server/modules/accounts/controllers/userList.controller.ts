import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toUserListDto } from "../dtos/users.dto";
import type { AccountsService } from "../interfaces/accounts.interface";
import { readUserQuery } from "../validators/users.validator";

// Controller: HTTP in, HTTP out. GET /api/users (#246): the account list on the Admin screen. It runs
// inside withAuth and withRole(["admin"]) (app/api/users/route.ts), so only an Admin gets here.
export function createUserListController(service: Pick<AccountsService, "listAccounts">): {
  list: AuthedHandler;
} {
  return {
    async list(request) {
      const query = readUserQuery(request);
      const page = await service.listAccounts(query);
      // Names, emails and when people last signed in: not for a shared cache.
      return Response.json(toUserListDto(page), { headers: { "Cache-Control": "no-store" } });
    },
  };
}
