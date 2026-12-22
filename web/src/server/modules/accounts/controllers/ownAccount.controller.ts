import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { Session } from "@/server/modules/auth";
import { toAccountDto } from "../dtos/ownAccount.dto";
import type { OwnAccountService, StoredOwnAccount } from "../interfaces/accounts.interface";
import { readUpdateAccountRequest } from "../validators/ownAccount.validator";

// Controller: HTTP in, HTTP out. GET and PATCH /api/account: the signed-in person's own account
// (#364). It runs inside withAuth (app/api/account/route.ts). Whose account it is comes from the
// session only, so nobody can read or rename someone else.
export function createOwnAccountController(service: OwnAccountService): {
  read: AuthedHandler;
  rename: AuthedHandler;
} {
  // The role is the session's: getSession has just read it from the profile.
  const reply = (account: StoredOwnAccount, session: Session) =>
    Response.json(toAccountDto(account, session.role), {
      headers: { "Cache-Control": "no-store" },
    });

  return {
    async read(_request, { session }) {
      return reply(await service.read(session.accessToken, session.userId), session);
    },

    async rename(request, { session }) {
      const { name } = await readUpdateAccountRequest(request);
      return reply(await service.rename(session.accessToken, session.userId, name), session);
    },
  };
}
