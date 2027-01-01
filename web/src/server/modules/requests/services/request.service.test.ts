import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditService } from "@/server/modules/audit";
import {
  AlreadyClosedError,
  AlreadyTakenError,
  AnswerNotFoundError,
  InvalidDocumentError,
  NotHandlerError,
  RequestNotFoundError,
} from "../errors";
import type {
  DocumentRequest,
  RequestClosing,
  RequestRepository,
  Viewer,
} from "../interfaces/requests.interface";
import { DefaultRequestService } from "./request.service";

const MEMBER: Viewer = { userId: "member-1", role: "member" };
const ADMIN: Viewer = { userId: "admin-1", role: "admin" };
const OTHER_ADMIN: Viewer = { userId: "admin-2", role: "admin" };
const ID = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";

function request(patch: Partial<DocumentRequest> = {}): DocumentRequest {
  return {
    id: ID,
    question: "Where is the 2025 budget?",
    note: null,
    askedAt: "2026-12-30T01:00:00+00:00",
    createdAt: "2026-12-30T01:05:00+00:00",
    status: "open",
    requester: { id: MEMBER.userId, name: "Mai" },
    handler: null,
    takenAt: null,
    document: null,
    reason: null,
    closedAt: null,
    ...patch,
  };
}

const taken = (by: Viewer = ADMIN, name = "Khanh") =>
  request({ status: "taken", handler: { id: by.userId, name }, takenAt: "2026-12-30T02:00:00Z" });

/** A repository that answers from a list of stored states, oldest first, and records the writes. */
function fakes(overrides: Partial<RequestRepository> & { stored?: DocumentRequest[] } = {}) {
  const events: AuditEvent[] = [];
  const closings: RequestClosing[] = [];
  const stored = [...(overrides.stored ?? [request()])];
  const repository: RequestRepository = {
    create: async () => ({ id: ID, isNew: true }),
    find: async () => (stored.length > 1 ? stored.shift()! : (stored[0] ?? null)),
    list: async () => ({ items: [], total: 0 }),
    take: async () => true,
    close: async (_id, _admin, closing) => {
      closings.push(closing);
      return "closed";
    },
    findDocument: async () => ({ id: DOC, name: "Budget 2025.xlsx", accessLevel: "member" }),
    roleOf: async () => "member",
    ...overrides,
  };
  const audit: AuditService = {
    record: async (event) => {
      events.push(event);
    },
  } as AuditService;
  return { service: new DefaultRequestService(repository, audit), events, closings };
}

describe("send", () => {
  it("creates the request from the caller's own answer and logs it once, by id", async () => {
    const seen: unknown[] = [];
    const { service, events } = fakes({
      create: async (...args) => {
        seen.push(args);
        return { id: ID, isNew: true };
      },
    });
    const result = await service.send(MEMBER, { requestId: "chat-req-1", note: "for the AGM" });
    expect(seen).toEqual([["member-1", "chat-req-1", "for the AGM"]]);
    expect(result).toEqual({ request: request(), isNew: true });
    expect(events).toEqual([{ actorId: "member-1", action: "request.send", target: ID }]);
  });

  it("returns the existing request on a second send and logs nothing", async () => {
    const { service, events } = fakes({ create: async () => ({ id: ID, isNew: false }) });
    await expect(service.send(MEMBER, { requestId: "chat-req-1" })).resolves.toMatchObject({
      isNew: false,
    });
    expect(events).toEqual([]);
  });

  it("refuses an answer that is not the caller's or had information", async () => {
    const { service, events } = fakes({ create: async () => null });
    await expect(service.send(MEMBER, { requestId: "x" })).rejects.toBeInstanceOf(
      AnswerNotFoundError,
    );
    expect(events).toEqual([]);
  });
});

describe("list", () => {
  it.each([
    [MEMBER, "member-1"],
    [{ userId: "ebmb-1", role: "ebmb" } as Viewer, "ebmb-1"],
    [ADMIN, null],
  ])("scopes %o to requester %s", async (viewer, requesterId) => {
    const filters: unknown[] = [];
    const { service } = fakes({
      list: async (filter) => {
        filters.push(filter);
        return { items: [], total: 0 };
      },
    });
    await service.list(viewer, { page: 2, pageSize: 10, status: "open" });
    expect(filters).toEqual([{ requesterId, status: "open", page: 2, pageSize: 10 }]);
  });
});

describe("take (TC2, AC3)", () => {
  it("takes an open request and logs it", async () => {
    const { service, events } = fakes({ stored: [taken()] });
    await expect(service.take(ADMIN, ID)).resolves.toEqual(taken());
    expect(events).toEqual([{ actorId: "admin-1", action: "request.take", target: ID }]);
  });

  it("tells the second Admin who took it first, and logs nothing", async () => {
    const { service, events } = fakes({ take: async () => false, stored: [taken(ADMIN, "Khanh")] });
    const error = await service.take(OTHER_ADMIN, ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlreadyTakenError);
    expect((error as AlreadyTakenError).handlerName).toBe("Khanh");
    expect(events).toEqual([]);
  });

  it("answers the same Admin pressing twice with the request, and logs nothing", async () => {
    const { service, events } = fakes({ take: async () => false, stored: [taken()] });
    await expect(service.take(ADMIN, ID)).resolves.toEqual(taken());
    expect(events).toEqual([]);
  });

  it("refuses a closed request as taken", async () => {
    const closed = { ...taken(), status: "rejected" as const, reason: "R" };
    const { service } = fakes({ take: async () => false, stored: [closed] });
    await expect(service.take(ADMIN, ID)).rejects.toBeInstanceOf(AlreadyTakenError);
  });

  it("answers not found for an unknown id", async () => {
    const { service } = fakes({ take: async () => false, stored: [] });
    await expect(service.take(ADMIN, ID)).rejects.toBeInstanceOf(RequestNotFoundError);
  });
});

describe("close (TC3)", () => {
  const done = { outcome: "done" as const, documentId: DOC, reason: "Sheet 2 has it" };
  const rejected = { outcome: "rejected" as const, reason: "We do not keep that" };

  it("closes with a document and a reason, and logs the document name", async () => {
    const { service, events, closings } = fakes({ stored: [taken(), taken()] });
    await service.close(ADMIN, ID, done);
    expect(closings).toEqual([{ status: "done", documentId: DOC, reason: "Sheet 2 has it" }]);
    expect(events).toEqual([
      {
        actorId: "admin-1",
        action: "request.done",
        target: ID,
        metadata: { document: "Budget 2025.xlsx" },
      },
    ]);
  });

  it("rejects with a reason and no document", async () => {
    const { service, events, closings } = fakes({ stored: [taken(), taken()] });
    await service.close(ADMIN, ID, rejected);
    expect(closings).toEqual([{ status: "rejected", documentId: null, reason: rejected.reason }]);
    expect(events).toEqual([{ actorId: "admin-1", action: "request.reject", target: ID }]);
  });

  it.each([
    ["an open request", request()],
    ["a request another Admin took", taken(OTHER_ADMIN)],
  ])("refuses %s: only the handler closes", async (_name, state) => {
    const { service, events } = fakes({ stored: [state] });
    await expect(service.close(ADMIN, ID, rejected)).rejects.toBeInstanceOf(NotHandlerError);
    expect(events).toEqual([]);
  });

  it("refuses a request closed already", async () => {
    const { service } = fakes({ stored: [{ ...taken(), status: "done", reason: "R" }] });
    await expect(service.close(ADMIN, ID, rejected)).rejects.toBeInstanceOf(AlreadyClosedError);
  });

  it.each([
    ["a document that does not exist", { findDocument: async () => null }],
    [
      "an EBMB document for a member",
      {
        findDocument: async () => ({ id: DOC, name: "Board.pdf", accessLevel: "ebmb" }),
      },
    ],
    ["a requester whose account is gone", { roleOf: async () => null }],
  ])("refuses %s, before writing", async (_name, override) => {
    const { service, closings, events } = fakes({ stored: [taken()], ...override });
    await expect(service.close(ADMIN, ID, done)).rejects.toBeInstanceOf(InvalidDocumentError);
    expect(closings).toEqual([]);
    expect(events).toEqual([]);
  });

  it("allows an EBMB document for an EBMB requester", async () => {
    const { service, events } = fakes({
      stored: [taken(), taken()],
      findDocument: async () => ({ id: DOC, name: "Board.pdf", accessLevel: "ebmb" }),
      roleOf: async () => "ebmb",
    });
    await service.close(ADMIN, ID, done);
    expect(events).toHaveLength(1);
  });

  it("refuses when the document is deleted while closing", async () => {
    const { service, events } = fakes({ stored: [taken()], close: async () => "no_document" });
    await expect(service.close(ADMIN, ID, done)).rejects.toBeInstanceOf(InvalidDocumentError);
    expect(events).toEqual([]);
  });

  it("refuses as closed when another call closed it first", async () => {
    const { service, events } = fakes({
      stored: [taken(), { ...taken(), status: "rejected", reason: "R" }],
      close: async () => "missed",
    });
    await expect(service.close(ADMIN, ID, rejected)).rejects.toBeInstanceOf(AlreadyClosedError);
    expect(events).toEqual([]);
  });
});
