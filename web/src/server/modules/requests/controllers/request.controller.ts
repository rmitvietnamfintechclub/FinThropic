import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import {
  AlreadyClosedError,
  AlreadyTakenError,
  AnswerNotFoundError,
  InvalidDocumentError,
  NotHandlerError,
  RequestNotFoundError,
} from "../errors";
import type { RequestService } from "../interfaces/requests.interface";
import {
  readClosing,
  readNewRequest,
  readRequestId,
  readRequestQuery,
} from "../validators/request.validator";

const NO_STORE = { "Cache-Control": "no-store" };

/** The answer for each refusal of the service; anything else goes on to withErrorHandler (500). */
function refusal(error: unknown, requestId: string): Response {
  const answer = (status: number, body: Record<string, unknown>) =>
    Response.json({ ...body, requestId }, { status, headers: NO_STORE });
  if (error instanceof AnswerNotFoundError || error instanceof RequestNotFoundError) {
    return answer(404, { error: "not_found" });
  }
  if (error instanceof AlreadyTakenError) {
    return answer(409, { error: "already_taken", handler: { name: error.handlerName } });
  }
  if (error instanceof AlreadyClosedError) return answer(409, { error: "already_closed" });
  if (error instanceof NotHandlerError) return answer(403, { error: "not_handler" });
  if (error instanceof InvalidDocumentError) return answer(400, { error: "invalid_document" });
  throw error;
}

// Controller: HTTP in, HTTP out (#391). send and list run inside withAuth and withRole of everyone who
// may chat; take and close inside withRole(["admin"]) (app/api/requests/).
export function createRequestController(service: RequestService): {
  send: AuthedHandler;
  list: AuthedHandler;
  take: AuthedHandler;
  close: AuthedHandler;
} {
  return {
    async send(request, { requestId, session }) {
      const body = await readNewRequest(request);
      try {
        const created = await service.send(session, body);
        return Response.json(created, { status: created.isNew ? 201 : 200, headers: NO_STORE });
      } catch (error) {
        return refusal(error, requestId);
      }
    },

    async list(request, { session }) {
      const query = readRequestQuery(request);
      const { items, total } = await service.list(session, query);
      return Response.json(
        { items, page: query.page, pageSize: query.pageSize, total },
        { headers: NO_STORE },
      );
    },

    async take(request, { requestId, session }) {
      const id = readRequestId(request);
      try {
        return Response.json(await service.take(session, id), { headers: NO_STORE });
      } catch (error) {
        return refusal(error, requestId);
      }
    },

    async close(request, { requestId, session }) {
      const id = readRequestId(request);
      const body = await readClosing(request);
      try {
        return Response.json(await service.close(session, id, body), { headers: NO_STORE });
      } catch (error) {
        return refusal(error, requestId);
      }
    },
  };
}
