import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import {
  AlreadyClosedError,
  AlreadyTakenError,
  AnswerNotFoundError,
  InvalidDocumentError,
  NotHandlerError,
  RequestNotFoundError,
} from "../errors";
import type { DocumentRequest, RequestService } from "../interfaces/requests.interface";
import { createRequestController } from "./request.controller";

const ID = "11111111-1111-4111-8111-111111111111";
const context = {
  requestId: "req-1",
  session: { userId: "admin-1", role: "admin", accessToken: "tok" },
} as AuthedContext;
const REQUEST = { id: ID, status: "taken" } as DocumentRequest;

function service(patch: Partial<RequestService> = {}): RequestService {
  return {
    send: async () => ({ request: REQUEST, isNew: true }),
    list: async () => ({ items: [REQUEST], total: 21 }),
    take: async () => REQUEST,
    close: async () => REQUEST,
    ...patch,
  };
}

const post = (path: string, body?: unknown) =>
  new Request(`http://localhost/api/requests${path}`, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("POST /api/requests", () => {
  it.each([
    [true, 201],
    [false, 200],
  ])("answers isNew %s with %i", async (isNew, status) => {
    const response = await createRequestController(
      service({ send: async () => ({ request: REQUEST, isNew }) }),
    ).send(post("", { requestId: "chat-1" }), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ request: REQUEST, isNew });
  });

  it("drops a question sent by the browser: the server copies it from the chat", async () => {
    const seen: unknown[] = [];
    await createRequestController(
      service({
        send: async (_viewer, body) => {
          seen.push(body);
          return { request: REQUEST, isNew: true };
        },
      }),
    ).send(post("", { requestId: "chat-1", question: "made up", note: " AGM " }), context);
    expect(seen).toEqual([{ requestId: "chat-1", note: "AGM" }]);
  });

  it.each([undefined, {}, { requestId: "" }, { requestId: "r", note: "x".repeat(501) }])(
    "refuses the body %j (400 through withErrorHandler)",
    async (body) => {
      await expect(
        createRequestController(service()).send(post("", body), context),
      ).rejects.toBeInstanceOf(ZodError);
    },
  );

  it("answers 404 when no such answer had no information", async () => {
    const response = await createRequestController(
      service({
        send: async () => {
          throw new AnswerNotFoundError();
        },
      }),
    ).send(post("", { requestId: "chat-1" }), context);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "not_found", requestId: "req-1" });
  });
});

describe("GET /api/requests", () => {
  it("answers one page with the query's paging", async () => {
    const response = await createRequestController(service()).list(
      new Request("http://localhost/api/requests?page=2&pageSize=10&status=taken"),
      context,
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      items: [REQUEST],
      page: 2,
      pageSize: 10,
      total: 21,
    });
  });

  it("refuses an unknown status", async () => {
    await expect(
      createRequestController(service()).list(
        new Request("http://localhost/api/requests?status=lost"),
        context,
      ),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe("POST /api/requests/:id/take", () => {
  it("passes the session and the id", async () => {
    const seen: unknown[] = [];
    const response = await createRequestController(
      service({
        take: async (admin, id) => {
          seen.push([admin.userId, id]);
          return REQUEST;
        },
      }),
    ).take(post(`/${ID}/take`), context);
    expect(response.status).toBe(200);
    expect(seen).toEqual([["admin-1", ID]]);
  });

  it("answers 409 already_taken with who took it (AC3)", async () => {
    const response = await createRequestController(
      service({
        take: async () => {
          throw new AlreadyTakenError("Khanh");
        },
      }),
    ).take(post(`/${ID}/take`), context);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "already_taken",
      handler: { name: "Khanh" },
      requestId: "req-1",
    });
  });

  it("refuses a bad id before the service", async () => {
    await expect(
      createRequestController(service()).take(post("/not-a-uuid/take"), context),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe("POST /api/requests/:id/close", () => {
  const close = (body: unknown) => post(`/${ID}/close`, body);

  it.each([
    { outcome: "done", documentId: "22222222-2222-4222-8222-222222222222", reason: "R" },
    { outcome: "rejected", reason: "R" },
  ])("accepts %j", async (body) => {
    const response = await createRequestController(service()).close(close(body), context);
    expect(response.status).toBe(200);
  });

  it.each([
    { outcome: "done", reason: "R" },
    { outcome: "done", documentId: "x", reason: "R" },
    { outcome: "rejected" },
    { outcome: "rejected", reason: "   " },
    { outcome: "later", reason: "R" },
  ])("refuses %j", async (body) => {
    await expect(
      createRequestController(service()).close(close(body), context),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it.each([
    [new RequestNotFoundError(), 404, "not_found"],
    [new NotHandlerError(), 403, "not_handler"],
    [new AlreadyClosedError(), 409, "already_closed"],
    [new InvalidDocumentError(), 400, "invalid_document"],
  ])("answers %o with %i %s", async (error, status, code) => {
    const response = await createRequestController(
      service({
        close: async () => {
          throw error;
        },
      }),
    ).close(close({ outcome: "rejected", reason: "R" }), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code, requestId: "req-1" });
  });

  it("lets any other error through to withErrorHandler", async () => {
    await expect(
      createRequestController(
        service({
          close: async () => {
            throw new Error("database down");
          },
        }),
      ).close(close({ outcome: "rejected", reason: "R" }), context),
    ).rejects.toThrow("database down");
  });
});
