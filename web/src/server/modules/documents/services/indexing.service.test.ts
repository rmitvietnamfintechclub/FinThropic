import { describe, expect, it } from "vitest";
import type {
  BatchFile,
  DocumentStatus,
  IndexingRepository,
} from "../interfaces/documents.interface";
import { DefaultIndexingService } from "./indexing.service";

const file = (
  documentId: string,
  status: DocumentStatus,
  storagePath = `${documentId}/a.pdf`,
): BatchFile => ({ documentId, status, error: null, storagePath });

function setup(files: BatchFile[] | null, inStorage: string[] = []) {
  const queued: string[] = [];
  let starts = 0;
  const repository: IndexingRepository = {
    batchFiles: async () => files,
    findFile: async (id) => files?.find((item) => item.documentId === id) ?? null,
    hasArrived: async (path) => inStorage.includes(path),
    queue: async (ids, from) => {
      const found = ids.filter((id) =>
        files?.some((item) => item.documentId === id && item.status === from),
      );
      queued.push(...found);
      return found.length;
    },
  };
  const service = new DefaultIndexingService(repository, {
    start: async () => {
      starts += 1;
    },
  });
  return { service, queued, starts: () => starts };
}

describe("DefaultIndexingService.confirmUpload", () => {
  it("queues only the files that reached Storage, then starts the worker once", async () => {
    const { service, queued, starts } = setup(
      [file("a", "uploading"), file("b", "uploading"), file("c", "ready")],
      ["a/a.pdf"],
    );
    await expect(service.confirmUpload("batch")).resolves.toBe("queued");
    expect(queued).toEqual(["a"]);
    expect(starts()).toBe(1);
  });

  it("answers conflict and starts nothing when no file arrived", async () => {
    const { service, queued, starts } = setup([file("a", "uploading")]);
    await expect(service.confirmUpload("batch")).resolves.toBe("conflict");
    expect(queued).toEqual([]);
    expect(starts()).toBe(0);
  });

  it("does nothing the second time", async () => {
    const { service, starts } = setup([file("a", "processing")], ["a/a.pdf"]);
    await expect(service.confirmUpload("batch")).resolves.toBe("queued");
    expect(starts()).toBe(0);
  });

  it("answers not_found for an unknown batch", async () => {
    await expect(setup(null).service.confirmUpload("batch")).resolves.toBe("not_found");
  });
});

describe("DefaultIndexingService.retry", () => {
  it("queues a failed document and starts the worker", async () => {
    const { service, queued, starts } = setup([file("a", "failed")]);
    await expect(service.retry("a")).resolves.toBe("queued");
    expect(queued).toEqual(["a"]);
    expect(starts()).toBe(1);
  });

  it.each<DocumentStatus>(["uploading", "processing", "ready"])(
    "refuses a document that is %s",
    async (status) => {
      const { service, starts } = setup([file("a", status)]);
      await expect(service.retry("a")).resolves.toBe("conflict");
      expect(starts()).toBe(0);
    },
  );

  it("refuses a document indexed straight from Drive: there is no file in Storage", async () => {
    const { service, queued } = setup([file("a", "failed", "drive:a:hash")]);
    await expect(service.retry("a")).resolves.toBe("conflict");
    expect(queued).toEqual([]);
  });

  it("answers not_found for an unknown document", async () => {
    await expect(setup([]).service.retry("a")).resolves.toBe("not_found");
  });
});
