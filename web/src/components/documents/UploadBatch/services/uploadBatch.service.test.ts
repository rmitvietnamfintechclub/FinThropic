import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError } from "@/utils/http";
import { createBatch, getBatch, listReplaceable } from "./uploadBatch.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
afterEach(() => vi.unstubAllGlobals());

const DOCUMENT = {
  id: "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f",
  name: "Sample.pdf",
  fileType: "pdf",
  accessLevel: "member",
  status: "ready",
  owner: "Sample Admin",
  error: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  academicYear: "2026",
  effectiveDate: null,
  isCurrent: true,
  supersedes: null,
};
const LIST = { items: [DOCUMENT], page: 1, pageSize: 20, total: 1 };
const CASES = [
  [
    "createBatch",
    () => createBatch({ accessLevel: "ebmb", academicYear: "2026", files: [] }),
    { batchId: DOCUMENT.id, files: [] },
    { batchId: "1" },
  ],
  ["getBatch", () => getBatch(DOCUMENT.id), { batchId: DOCUMENT.id, files: [] }, { files: {} }],
  ["listReplaceable", () => listReplaceable(), LIST, { pageSize: 0 }],
] as const;

describe("upload service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );
});
