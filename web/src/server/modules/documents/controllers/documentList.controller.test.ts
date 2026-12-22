import { describe, expect, it } from "vitest";
import type { DocumentQueryDto } from "@/contracts/documents.dto";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type { ListedDocument } from "../interfaces/documents.interface";
import { DefaultDocumentListService } from "../services/documentList.service";
import { createDocumentListController } from "./documentList.controller";

const context: AuthedContext = {
  requestId: "r1",
  session: { userId: "admin-1", role: "admin", accessToken: "tok" },
};

const listed: ListedDocument = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Handbook.pdf",
  fileType: "pdf",
  accessLevel: "member",
  status: "ready",
  owner: "Admin",
  error: null,
  createdAt: "2026-12-01T03:04:05.123456+00:00",
  academicYear: "2026",
  effectiveDate: "2026-10-26",
  isCurrent: true,
  supersedes: { id: "22222222-2222-4222-8222-222222222222", name: "Old handbook.pdf" },
};

function controller(items: ListedDocument[] = [listed]) {
  const queries: DocumentQueryDto[] = [];
  const { list } = createDocumentListController(
    new DefaultDocumentListService({
      list: async (query) => (queries.push(query), { items, total: 41 }),
    }),
  );
  // Through withErrorHandler, as the route runs it, so a thrown error becomes its real status.
  const get = (search = "") =>
    withErrorHandler((request, base) => list(request, { ...base, ...context }))(
      new Request(`http://localhost/api/documents${search}`),
    );
  return { get, queries };
}

describe("GET /api/documents", () => {
  it("answers one page in the contract's shape, dates in UTC, not cached", async () => {
    const { get, queries } = controller();
    const response = await get("?page=3&search=hand&status=ready&sort=name");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      items: [{ ...listed, createdAt: "2026-12-01T03:04:05.123Z" }],
      page: 3,
      pageSize: 20,
      total: 41,
    });
    expect(queries).toEqual([
      { page: 3, pageSize: 20, search: "hand", status: "ready", versions: "current" },
    ]);
  });

  it.each(["?status=lost", "?accessLevel=admin", "?versions=old", "?page=0", "?pageSize=101"])(
    "answers 400 for %s, and reads nothing",
    async (search) => {
      const { get, queries } = controller();
      expect((await get(search)).status).toBe(400);
      expect(queries).toEqual([]);
    },
  );

  it("answers 500, not 400, when a stored document breaks the contract", async () => {
    const { get } = controller([{ ...listed, fileType: "exe" }]);
    expect((await get()).status).toBe(500);
  });
});
