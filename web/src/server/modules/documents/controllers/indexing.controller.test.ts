import { describe, expect, it } from "vitest";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import type { IndexingService, QueueResult } from "../interfaces/documents.interface";
import { createIndexingController } from "./indexing.controller";

const ID = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const context = { requestId: "req-1" } as AuthedContext;
const at = (path: string) => new Request(`http://localhost/api/documents/${path}`);

function controller(result: QueueResult, seen: string[] = []) {
  const service: IndexingService = {
    confirmUpload: async (id) => (seen.push(id), result),
    retry: async (id) => (seen.push(id), result),
    status: async (id) => {
      seen.push(id);
      if (result !== "queued") return null;
      return [{ documentId: DOC, status: "failed", error: "no text", storagePath: "secret/a.pdf" }];
    },
  };
  return createIndexingController(service);
}

describe("indexing controller", () => {
  it("reads the id before /uploaded and /retry", async () => {
    const seen: string[] = [];
    const handlers = controller("queued", seen);
    expect((await handlers.uploaded(at(`batches/${ID}/uploaded`), context)).status).toBe(204);
    expect((await handlers.retry(at(`${DOC}/retry`), context)).status).toBe(202);
    expect(seen).toEqual([ID, DOC]);
  });

  it("gives each file's status and never its storage path", async () => {
    const response = await controller("queued").status(at(`batches/${ID}`), context);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      batchId: ID,
      files: [{ documentId: DOC, status: "failed", error: "no text" }],
    });
  });

  it.each([
    ["not_found", 404],
    ["conflict", 409],
  ] as const)("answers %s with %i", async (result, status) => {
    const handlers = controller(result);
    const response = await handlers.retry(at(`${DOC}/retry`), context);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: result, requestId: "req-1" });
    expect((await handlers.uploaded(at(`batches/${ID}/uploaded`), context)).status).toBe(status);
  });

  it("answers 404 for the status of an unknown batch, and refuses a bad id", async () => {
    const handlers = controller("not_found");
    expect((await handlers.status(at(`batches/${ID}`), context)).status).toBe(404);
    await expect(handlers.retry(at("nope/retry"), context)).rejects.toMatchObject({
      name: "ZodError",
    });
  });
});
