import { describe, expect, it } from "vitest";
import type { BatchRequestDto } from "@/contracts/documents.dto";
import type { AuditEvent } from "@/server/modules/audit";
import type { NewBatchRows, UploadRepository } from "../interfaces/documents.interface";
import { DefaultUploadService } from "./upload.service";

const ADMIN = "00000000-0000-4000-8000-00000000000a";

function fakes(options: { failSign?: boolean; copyOf?: string } = {}) {
  const calls: string[] = [];
  const batches: NewBatchRows[] = [];
  const events: AuditEvent[] = [];
  const repository: UploadRepository = {
    async signUpload(path) {
      calls.push(`sign ${path}`);
      if (options.failSign) throw new Error("Storage is down");
      return `https://storage.test/upload/${path}?token=t`;
    },
    async createBatch(rows) {
      calls.push("write");
      batches.push(rows);
      return "batch-1";
    },
    async findSameFile(name) {
      return name === options.copyOf ? name : null;
    },
  };
  let next = 0;
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  const service = new DefaultUploadService(
    repository,
    {
      async record(event) {
        calls.push("audit");
        events.push(event);
      },
    },
    () => ids[next++] ?? "unexpected",
  );
  return { service, calls, batches, events };
}

const input: BatchRequestDto = {
  accessLevel: "member",
  academicYear: "2026",
  files: [
    { name: "Quy chế tài chính.pdf", size: 1000 },
    { name: "budget.xlsx", size: 2000, supersedesId: "33333333-3333-4333-8333-333333333333" },
  ],
};

describe("DefaultUploadService.createBatch", () => {
  it("signs one upload per file, then writes the rows, then records one audit event", async () => {
    const { service, calls } = fakes();
    await service.createBatch(ADMIN, input);
    expect(calls).toEqual([
      "sign 11111111-1111-4111-8111-111111111111/Quy che tai chinh.pdf",
      "sign 22222222-2222-4222-8222-222222222222/budget.xlsx",
      "write",
      "audit",
    ]);
  });

  it("writes every file as the Admin's, at the chosen level, with its type and version fields", async () => {
    const { service, batches } = fakes();
    await service.createBatch(ADMIN, input);
    expect(batches).toEqual([
      {
        adminId: ADMIN,
        accessLevel: "member",
        academicYear: "2026",
        effectiveDate: null,
        documents: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Quy chế tài chính.pdf",
            fileType: "pdf",
            storagePath: "11111111-1111-4111-8111-111111111111/Quy che tai chinh.pdf",
            supersedesId: null,
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            name: "budget.xlsx",
            fileType: "xlsx",
            storagePath: "22222222-2222-4222-8222-222222222222/budget.xlsx",
            supersedesId: "33333333-3333-4333-8333-333333333333",
          },
        ],
      },
    ]);
  });

  it("answers with the batch id and, per file in the order sent, its id and upload URL", async () => {
    const { service } = fakes();
    const created = await service.createBatch(ADMIN, input);
    expect(created).toEqual({
      batchId: "batch-1",
      files: [
        {
          name: "Quy chế tài chính.pdf",
          documentId: "11111111-1111-4111-8111-111111111111",
          uploadUrl:
            "https://storage.test/upload/11111111-1111-4111-8111-111111111111/Quy che tai chinh.pdf?token=t",
          duplicateOf: null,
        },
        {
          name: "budget.xlsx",
          documentId: "22222222-2222-4222-8222-222222222222",
          uploadUrl:
            "https://storage.test/upload/22222222-2222-4222-8222-222222222222/budget.xlsx?token=t",
          duplicateOf: null,
        },
      ],
    });
  });

  it("records the upload once, naming every file", async () => {
    const { service, events } = fakes();
    await service.createBatch(ADMIN, input);
    expect(events).toEqual([
      {
        actorId: ADMIN,
        action: "document.upload",
        target: "2 files",
        metadata: { files: ["Quy chế tài chính.pdf", "budget.xlsx"], accessLevel: "member" },
      },
    ]);
  });

  it("names the file itself when a batch has one file", async () => {
    const { service, events } = fakes();
    await service.createBatch(ADMIN, { ...input, files: [{ name: "a.csv", size: 1 }] });
    expect(events[0]?.target).toBe("a.csv");
  });

  it("writes nothing and records nothing when Storage cannot sign", async () => {
    const { service, calls } = fakes({ failSign: true });
    await expect(service.createBatch(ADMIN, input)).rejects.toThrow("Storage is down");
    expect(calls.filter((call) => call === "write" || call === "audit")).toEqual([]);
  });

  it("gives a copy no row and no URL, and names the document it copies", async () => {
    const { service, batches, events } = fakes({ copyOf: "Quy chế tài chính.pdf" });
    const created = await service.createBatch(ADMIN, input);
    expect(created.files).toEqual([
      {
        name: "Quy chế tài chính.pdf",
        documentId: null,
        uploadUrl: null,
        duplicateOf: "Quy chế tài chính.pdf",
      },
      expect.objectContaining({ name: "budget.xlsx", duplicateOf: null }),
    ]);
    expect(batches[0]?.documents.map((document) => document.name)).toEqual(["budget.xlsx"]);
    expect(events[0]?.target).toBe("budget.xlsx");
  });

  it("never treats a file that replaces an older version as a copy", async () => {
    const { service } = fakes({ copyOf: "budget.xlsx" });
    const created = await service.createBatch(ADMIN, input);
    expect(created.files[1]).toMatchObject({ duplicateOf: null, documentId: expect.any(String) });
  });
});
