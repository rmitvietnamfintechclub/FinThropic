import { describe, expect, it } from "vitest";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { createDocumentRemovalController } from "./documentRemoval.controller";

const ADMIN = "00000000-0000-4000-8000-00000000000a";
const DOC = "11111111-1111-4111-8111-111111111111";
const context = {
  requestId: "req-1",
  session: { userId: ADMIN, role: "admin", accessToken: "tok" },
} as AuthedContext;

const del = (id: string) =>
  new Request(`http://localhost/api/documents/${id}`, { method: "DELETE" });

describe("DELETE /api/documents/:id controller", () => {
  it("answers 204 with no body and passes the Admin of the session", async () => {
    const seen: [string, string][] = [];
    const response = await createDocumentRemovalController({
      remove: async (adminId, documentId) => {
        seen.push([adminId, documentId]);
        return true;
      },
    }).remove(del(DOC), context);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(seen).toEqual([[ADMIN, DOC]]);
  });

  it("answers 404 not_found when there is no such document", async () => {
    const response = await createDocumentRemovalController({
      remove: async () => false,
    }).remove(del(DOC), context);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "not_found", requestId: "req-1" });
  });

  it.each(["not-a-uuid", "%E0%A4%A"])(
    "refuses the id %j before the service is called (400)",
    async (id) => {
      let called = false;
      const handler = createDocumentRemovalController({
        remove: async () => {
          called = true;
          return true;
        },
      }).remove;
      await expect(handler(del(id), context)).rejects.toMatchObject({ name: "ZodError" });
      expect(called).toBe(false);
    },
  );
});
