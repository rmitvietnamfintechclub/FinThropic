import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { Session } from "@/server/modules/auth";
import { toAccountDto } from "../dtos/ownAccount.dto";
import type { OwnAccount, OwnAccountService } from "../interfaces/accounts.interface";
import { avatarTypeOf, readAvatarId, readAvatarRequest } from "../validators/avatar.validator";
import { readUpdateAccountRequest } from "../validators/ownAccount.validator";

// Controller: HTTP in, HTTP out. GET and PATCH /api/account: the signed-in person's own account
// (#364), and its picture under /api/account/avatar (#365). It runs inside withAuth
// (app/api/account/route.ts). Whose account it is comes from the session only, so nobody can read or
// change someone else's.
export function createOwnAccountController(service: OwnAccountService): {
  read: AuthedHandler;
  rename: AuthedHandler;
  saveAvatar: AuthedHandler;
  removeAvatar: AuthedHandler;
  showAvatar: AuthedHandler;
} {
  // The role is the session's: getSession has just read it from the profile.
  const reply = (account: OwnAccount, session: Session) =>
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

    async saveAvatar(request, { session }) {
      const avatar = await readAvatarRequest(request);
      return reply(await service.saveAvatar(session.accessToken, session.userId, avatar), session);
    },

    async removeAvatar(_request, { session }) {
      return reply(await service.removeAvatar(session.accessToken, session.userId), session);
    },

    async showAvatar(request, { requestId, session }) {
      const own = readAvatarId(request) === session.userId;
      const bytes = own ? await service.readAvatar(session.accessToken, session.userId) : null;
      // The type comes from the bytes again: a person can write to Storage without our route.
      const type = bytes && avatarTypeOf(bytes);
      if (!type) return Response.json({ error: "not_found", requestId }, { status: 404 });
      return new Response(bytes, {
        headers: { "Content-Type": type, "Cache-Control": "no-store" },
      });
    },
  };
}
