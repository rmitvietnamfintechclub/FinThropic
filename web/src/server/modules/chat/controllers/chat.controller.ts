import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { toChatAnswerDto } from "../dtos/chat.dto";
import { ConversationNotFoundError } from "../errors";
import type { ChatService } from "../interfaces/chat.interface";
import { readChatRequest } from "../validators/chat.validator";

/**
 * Feature gate checked before auth until the club turns the chat on (consent is checked by
 * withConsent, #108). Off in production by default, so the route answers 404 everywhere else.
 */
export function withChatEnabled(isEnabled: () => boolean, handler: Handler): Handler {
  return async function handleEnabledGate(request, context) {
    if (!isEnabled()) {
      return Response.json({ error: "not_found", requestId: context.requestId }, { status: 404 });
    }
    return handler(request, context);
  };
}

// Controller: HTTP in, HTTP out. Validates, calls one service, shapes the response.
// Typed as AuthedHandler so the route must wrap it in withAuth (and withRole).
export function createChatController(service: ChatService): AuthedHandler {
  return async function handleChat(request, { requestId, session }) {
    const input = await readChatRequest(request);

    try {
      const answer = await service.ask({ ...input, session, requestId });
      return Response.json(toChatAnswerDto(answer, requestId));
    } catch (error) {
      // Not the caller's conversation, or deleted meanwhile (#400): the same answer either way.
      if (error instanceof ConversationNotFoundError) {
        return Response.json({ error: "not_found", requestId }, { status: 404 });
      }
      // The AI provider failed or timed out: a dependency is down (503), never the fallback reply,
      // so a member is not told "not in the documents" when the answer may well be there.
      if (error instanceof ProviderError) {
        return Response.json({ error: "ai_unavailable", requestId }, { status: 503 });
      }
      throw error;
    }
  };
}
