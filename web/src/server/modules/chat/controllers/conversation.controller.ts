import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import {
  toConversationDto,
  toConversationListDto,
  toConversationSummaryDto,
} from "../dtos/conversation.dto";
import { ConversationNotFoundError } from "../errors";
import type { ConversationService } from "../interfaces/chat.interface";
import {
  readConversationId,
  readConversationQuery,
  readRatingRequest,
  readRenameRequest,
} from "../validators/conversation.validator";

/** Someone's chat history is not for a shared cache. */
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Someone else's conversation and one that does not exist end the same way, 404 not_found, so an id
 * never tells whether another member's conversation exists.
 */
async function notFoundAs404(requestId: string, respond: () => Promise<Response>) {
  try {
    return await respond();
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      return Response.json({ error: "not_found", requestId }, { status: 404 });
    }
    throw error;
  }
}

// Controller: HTTP in, HTTP out for the history routes (#401). Each one validates, calls one service
// method with the server-verified session, and shapes the response. Typed as AuthedHandler, so the
// routes must wrap them in withAuth (and withRole).
export function createConversationController(service: ConversationService): {
  list: AuthedHandler;
  open: AuthedHandler;
  rename: AuthedHandler;
  remove: AuthedHandler;
  rate: AuthedHandler;
} {
  return {
    async list(request, { session }) {
      const page = await service.list(session, readConversationQuery(request));
      return Response.json(toConversationListDto(page), { headers: NO_STORE });
    },

    open: (request, { requestId, session }) =>
      notFoundAs404(requestId, async () => {
        const conversation = await service.open(readConversationId(request), session);
        return Response.json(toConversationDto(conversation), { headers: NO_STORE });
      }),

    rename: (request, { requestId, session }) =>
      notFoundAs404(requestId, async () => {
        const id = readConversationId(request);
        const { title } = await readRenameRequest(request);
        const renamed = await service.rename(id, title, session);
        return Response.json(toConversationSummaryDto(renamed), { headers: NO_STORE });
      }),

    remove: (request, { requestId, session }) =>
      notFoundAs404(requestId, async () => {
        await service.remove(readConversationId(request), session);
        return new Response(null, { status: 204 });
      }),

    // POST /api/ratings (#495).
    rate: (request, { requestId, session }) =>
      notFoundAs404(requestId, async () => {
        await service.rate(await readRatingRequest(request), session);
        return new Response(null, { status: 204 });
      }),
  };
}
