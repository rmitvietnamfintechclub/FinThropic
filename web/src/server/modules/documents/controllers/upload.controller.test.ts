import { describe, expect, it } from "vitest";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { SupersededNotFoundError } from "../errors";
import type { UploadService } from "../interfaces/documents.interface";
import { createUploadController } from "./upload.controller";

const ADMIN = "00000000-0000-4000-8000-00000000000a";
const context = {
  requestId: "req-1",
  session: { userId: ADMIN, role: "admin", accessToken: "tok" },
} as AuthedContext;

const created = {
  batchId: "44444444-4444-4444-8444-444444444444",
  files: [
    {
      name: "a.pdf",
      documentId: "11111111-1111-4111-8111-111111111111",
      uploadUrl: "https://storage.test/a?token=t",
      duplicateOf: null,
    },
  ],
};

function post(body: unknown) {
  return new Request("http://localhost/api/documents/batches", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const valid = { accessLevel: "member", academicYear: "2026", files: [{ name: "a.pdf", size: 10 }] };

function controller(service: Partial<UploadService>) {
  return createUploadController({
    createBatch: async () => created,
    ...service,
  });
}

describe("POST /api/documents/batches controller", () => {
  it("answers 201 with the batch, and the owner is the Admin of the session", async () => {
    const seen: string[] = [];
    const response = await controller({
      createBatch: async (adminId) => {
        seen.push(adminId);
        return created;
      },
    }).createBatch(post({ ...valid, owner: "someone-else" }), context);
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual(created);
    expect(seen).toEqual([ADMIN]);
  });

  it.each([
    [
      "21 files",
      { ...valid, files: Array.from({ length: 21 }, (_, i) => ({ name: `f${i}.pdf`, size: 1 })) },
    ],
    ["a 25 MB file", { ...valid, files: [{ name: "big.pdf", size: 25 * 1024 * 1024 }] }],
    ["a .pptx", { ...valid, files: [{ name: "deck.pptx", size: 10 }] }],
    ["no file", { ...valid, files: [] }],
    ["no level", { academicYear: "2026", files: [{ name: "a.pdf", size: 10 }] }],
    [
      "no academic year or effective date",
      { accessLevel: "member", files: [{ name: "a.pdf", size: 10 }] },
    ],
  ])("refuses %s before the service is called (400)", async (_case, body) => {
    let called = false;
    const handler = controller({
      createBatch: async () => {
        called = true;
        return created;
      },
    }).createBatch;
    // The ZodError becomes 400 invalid_request in withErrorHandler.
    await expect(handler(post(body), context)).rejects.toMatchObject({ name: "ZodError" });
    expect(called).toBe(false);
  });

  it("answers 400 when a file replaces a document that does not exist", async () => {
    const response = await controller({
      createBatch: async () => {
        throw new SupersededNotFoundError();
      },
    }).createBatch(post(valid), context);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid_request",
      requestId: "req-1",
    });
  });
});
