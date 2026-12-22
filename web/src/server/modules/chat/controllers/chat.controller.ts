import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { logger } from "@/server/utils/logger";
import { toChatAnswerDto } from "../dtos/chat.dto";
import { ConversationNotFoundError } from "../errors";
import type { ChatService } from "../interfaces/chat.interface";
import { formatNdjsonEvent } from "../rag/steps/stream.step";
import { readChatRequest } from "../validators/chat.validator";

const NDJSON_HEADERS = {
  "Content-Type": "application/x-ndjson",
  "Cache-Control": "no-store",
};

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

function errorToResponse(error: unknown, requestId: string): Response | null {
  // Not the caller's conversation, or deleted meanwhile (#400): the same answer either way.
  if (error instanceof ConversationNotFoundError) {
    return Response.json({ error: "not_found", requestId }, { status: 404 });
  }
  // The AI provider failed or timed out: a dependency is down (503), never the fallback reply,
  // so a member is not told "not in the documents" when the answer may well be there.
  if (error instanceof ProviderError) {
    return Response.json({ error: "ai_unavailable", requestId }, { status: 503 });
  }
  return null;
}

// Controller: HTTP in, HTTP out. Validates, calls one service, shapes the response.
// Streams `application/x-ndjson` (`delta` lines then `done`) as soon as the first safe delta
// arrives (#405, PBI-028.1); fallback replies and pre-stream errors return plain JSON.
// Typed as AuthedHandler so the route must wrap it in withAuth (and withRole).
export function createChatController(service: ChatService): AuthedHandler {
  return async function handleChat(request, { requestId, session }) {
    const input = await readChatRequest(request);

    if (!service.askStream) {
      try {
        const answer = await service.ask({ ...input, session, requestId });
        return Response.json(toChatAnswerDto(answer, requestId));
      } catch (error) {
        const mapped = errorToResponse(error, requestId);
        if (mapped) return mapped;
        throw error;
      }
    }

    const encoder = new TextEncoder();
    const abortController = new AbortController();
    const onRequestAbort = () => abortController.abort();
    if (request.signal.aborted) {
      abortController.abort();
    } else {
      request.signal.addEventListener("abort", onRequestAbort, { once: true });
    }

    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    let streamStarted = false;
    let streamClosed = false;

    const cleanupSignal = () => {
      request.signal.removeEventListener("abort", onRequestAbort);
    };

    const enqueueLine = (line: string) => {
      if (streamClosed || !streamController) return;
      try {
        streamController.enqueue(encoder.encode(line));
      } catch {
        streamClosed = true;
      }
    };

    const closeStream = () => {
      if (streamClosed || !streamController) return;
      streamClosed = true;
      try {
        streamController.close();
      } catch {
        // Already closed or cancelled by the client.
      }
    };

    return new Promise<Response>((resolveResponse, rejectResponse) => {
      const startStreamIfNeeded = () => {
        if (streamStarted) return;
        streamStarted = true;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
          cancel() {
            streamClosed = true;
            abortController.abort();
          },
        });
        resolveResponse(new Response(body, { status: 200, headers: NDJSON_HEADERS }));
      };

      const runPromise = service.askStream!(
        { ...input, session, requestId },
        {
          signal: abortController.signal,
          onDelta(text) {
            if (text.length === 0 || streamClosed) return;
            startStreamIfNeeded();
            enqueueLine(formatNdjsonEvent({ type: "delta", text }));
          },
        },
      );

      runPromise
        .then((answer) => {
          const dto = toChatAnswerDto(answer, requestId);
          if (!streamStarted) {
            // Fallback replies (threshold miss or model refusal) and non-streaming adapters finish
            // without streaming any deltas (#404 Rules).
            resolveResponse(Response.json(dto));
            return;
          }
          enqueueLine(formatNdjsonEvent({ type: "done", answer: dto }));
          closeStream();
        })
        // After then, not beside it: an answer that breaks the contract throws above, and must end
        // the stream too, or the reader waits forever.
        .catch((error: unknown) => {
          if (!streamStarted) {
            const mapped = errorToResponse(error, requestId);
            if (mapped) {
              resolveResponse(mapped);
            } else {
              rejectResponse(error);
            }
            return;
          }
          // Mid-stream failure: never send `done` so the client detects a broken stream and offers
          // Retry. When generation failed, no half answer was saved (saveTurn runs only after it).
          logger.warn("chat stream interrupted", {
            requestId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          });
          closeStream();
        })
        .finally(cleanupSignal);
    });
  };
}
