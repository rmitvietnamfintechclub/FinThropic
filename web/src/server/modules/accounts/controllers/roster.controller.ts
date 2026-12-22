import "server-only";
import { rosterPreviewDtoSchema, rosterResultDtoSchema } from "@/contracts/accounts.dto";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { checked } from "../dtos/users.dto";
import { RosterColumnsError } from "../errors";
import type { RosterService } from "../interfaces/accounts.interface";
import { readRosterRequest } from "../validators/users.validator";

/** Names and emails: not for a shared cache. */
const NO_STORE = { "Cache-Control": "no-store" };

async function columnsAs400(requestId: string, respond: () => Promise<Response>) {
  try {
    return await respond();
  } catch (error) {
    if (error instanceof RosterColumnsError) {
      return Response.json({ error: "invalid_request", requestId }, { status: 400 });
    }
    throw error;
  }
}

// Controller: HTTP in, HTTP out, for POST /api/users/import/preview and POST /api/users/import (#497).
// Both run inside withAuth and withRole(["admin"]), so the acting Admin is the session's.
export function createRosterController(service: RosterService): {
  preview: AuthedHandler;
  save: AuthedHandler;
} {
  return {
    preview: (request, { requestId }) =>
      columnsAs400(requestId, async () => {
        const rows = await service.preview(await readRosterRequest(request));
        const body = checked(rosterPreviewDtoSchema, { rows }, "roster preview");
        return Response.json(body, { headers: NO_STORE });
      }),

    save: (request, { requestId, session }) =>
      columnsAs400(requestId, async () => {
        const result = await service.save(session.userId, await readRosterRequest(request));
        const body = checked(rosterResultDtoSchema, result, "roster result");
        return Response.json(body, { headers: NO_STORE });
      }),
  };
}
