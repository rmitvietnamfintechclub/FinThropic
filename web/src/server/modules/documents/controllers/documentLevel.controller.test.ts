import { describe, expect, it } from "vitest";
import { documentDtoSchema } from "@/contracts/documents.dto";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type { AuditEvent } from "@/server/modules/audit";
import type { ListedDocument } from "../interfaces/documents.interface";
import { DefaultDocumentLevelService } from "../services/documentLevel.service";
import { createDocumentLevelController } from "./documentLevel.controller";

const ADMIN = "00000000-0000-4000-8000-00000000000a";
const DOC = "11111111-1111-4111-8111-111111111111";
const context: AuthedContext = {
  requestId: "req-1",
  session: { userId: ADMIN, role: "admin", accessToken: "tok" },
};

const stored: ListedDocument = {
  id: DOC,
  name: "Quy chế tài chính.pdf",
  fileType: "pdf",
  accessLevel: "member",
  status: "ready",
  owner: "Admin",
  error: null,
  createdAt: "2026-12-01T03:04:05.123456+00:00",
  academicYear: "2026",
  effectiveDate: null,
  isCurrent: true,
  supersedes: null,
};

/** The real controller and service over one document kept in memory (null: there is none). */
function setup(
  start: ListedDocument | null = stored,
  options: { auditFails?: boolean; goneBeforeChange?: boolean } = {},
) {
  let document = start && { ...start };
  const events: AuditEvent[] = [];
  const reads: string[] = [];
  const service = new DefaultDocumentLevelService(
    {
      find: async (id) => (reads.push(id), document),
      changeLevel: async (id, level) => {
        reads.push(id);
        if (!document || options.goneBeforeChange) return null;
        document = { ...document, accessLevel: level };
        return document;
      },
    },
    {
      record: async (event) => {
        if (options.auditFails) throw new Error("audit is down");
        events.push(event);
      },
    },
  );
  const { update } = createDocumentLevelController(service);
  // Through withErrorHandler, as the route runs it, so a thrown error becomes its real status.
  const patch = (body: string, id = DOC) =>
    withErrorHandler((request, base) => update(request, { ...base, ...context }))(
      new Request(`http://localhost/api/documents/${id}`, { method: "PATCH", body }),
    );
  return { patch, events, reads, level: () => document?.accessLevel };
}

const to = (accessLevel: string) => JSON.stringify({ accessLevel });

describe("PATCH /api/documents/:id", () => {
  it("answers the changed document in the contract's shape, not cached, and records it once", async () => {
    const { patch, events } = setup();
    const response = await patch(to("ebmb"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body: unknown = await response.json();
    expect(body).toEqual({
      ...stored,
      accessLevel: "ebmb",
      createdAt: "2026-12-01T03:04:05.123Z",
    });
    expect(documentDtoSchema.safeParse(body).success).toBe(true);
    expect(events).toEqual([
      {
        actorId: ADMIN,
        action: "document.reclassify",
        target: "Quy chế tài chính.pdf",
        metadata: { from: "member", to: "ebmb" },
      },
    ]);
  });

  it("answers 200 and records nothing when the document already has that level", async () => {
    const { patch, events } = setup();
    const response = await patch(to("member"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ id: DOC, accessLevel: "member" });
    expect(events).toEqual([]);
  });

  it("answers 404 and records nothing when there is no such document", async () => {
    const { patch, events } = setup(null);
    const response = await patch(to("ebmb"));
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: "not_found" });
    expect(events).toEqual([]);
  });

  it("changes nothing when the audit event cannot be written", async () => {
    const { patch, level } = setup(stored, { auditFails: true });
    expect((await patch(to("ebmb"))).status).toBe(500);
    expect(level()).toBe("member");
  });

  it("answers 404 when another Admin deletes the document a moment before the change", async () => {
    const { patch } = setup(stored, { goneBeforeChange: true });
    expect((await patch(to("ebmb"))).status).toBe(404);
  });

  it.each([
    ["an unknown level", to("admin"), DOC],
    ["no level", "{}", DOC],
    ["a body that is not JSON", "nope", DOC],
    ["an id that is not a uuid", to("ebmb"), "not-a-uuid"],
  ])("answers 400 for %s, before anything is read", async (_what, body, id) => {
    const { patch, events, reads } = setup();
    expect((await patch(body, id)).status).toBe(400);
    expect(reads).toEqual([]);
    expect(events).toEqual([]);
  });

  it("answers 500, not 400, when the stored document breaks the contract", async () => {
    const { patch } = setup({ ...stored, fileType: "exe" });
    expect((await patch(to("ebmb"))).status).toBe(500);
  });
});
