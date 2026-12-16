import { describe, expect, it } from "vitest";
import type { AuditEvent } from "@/server/modules/audit";
import type {
  DocumentRemovalRepository,
  DocumentToRemove,
} from "../interfaces/documents.interface";
import { DefaultDocumentRemovalService } from "./documentRemoval.service";

const ADMIN = "00000000-0000-4000-8000-00000000000a";
const DOC = "11111111-1111-4111-8111-111111111111";

const uploaded: DocumentToRemove = {
  id: DOC,
  name: "Quy chế tài chính.pdf",
  accessLevel: "member",
  storagePath: `${DOC}/Quy che tai chinh.pdf`,
};

function fakes(
  document: DocumentToRemove | null,
  options: { goneBeforeDelete?: boolean; storageFails?: boolean } = {},
) {
  const calls: string[] = [];
  const events: AuditEvent[] = [];
  const repository: DocumentRemovalRepository = {
    async find(id) {
      calls.push(`find ${id}`);
      return document;
    },
    async deleteRow(id) {
      calls.push(`delete row ${id}`);
      return !options.goneBeforeDelete;
    },
    async removeObject(path) {
      calls.push(`remove object ${path}`);
      if (options.storageFails) throw new Error("Storage is down");
    },
  };
  const service = new DefaultDocumentRemovalService(repository, {
    async record(event) {
      calls.push("audit");
      events.push(event);
    },
  });
  return { service, calls, events };
}

describe("DefaultDocumentRemovalService.remove", () => {
  it("deletes the row (and its chunks) first, then the file, then records it", async () => {
    const { service, calls } = fakes(uploaded);
    await expect(service.remove(ADMIN, DOC)).resolves.toBe(true);
    expect(calls).toEqual([
      `find ${DOC}`,
      `delete row ${DOC}`,
      `remove object ${DOC}/Quy che tai chinh.pdf`,
      "audit",
    ]);
  });

  it("records the delete with the Admin, the document name and its level", async () => {
    const { service, events } = fakes(uploaded);
    await service.remove(ADMIN, DOC);
    expect(events).toEqual([
      {
        actorId: ADMIN,
        action: "document.delete",
        target: "Quy chế tài chính.pdf",
        metadata: { accessLevel: "member", file: "removed" },
      },
    ]);
  });

  it("touches no Storage object for a document indexed from Drive (ADR 0038)", async () => {
    const { service, calls, events } = fakes({ ...uploaded, storagePath: "drive:abc:rev1" });
    await expect(service.remove(ADMIN, DOC)).resolves.toBe(true);
    expect(calls.some((call) => call.startsWith("remove object"))).toBe(false);
    expect(events[0]?.metadata).toEqual({ accessLevel: "member", file: "none" });
  });

  it("still deletes and records when Storage fails: the row and chunks are already gone", async () => {
    const { service, calls, events } = fakes(uploaded, { storageFails: true });
    await expect(service.remove(ADMIN, DOC)).resolves.toBe(true);
    expect(calls).toContain(`delete row ${DOC}`);
    expect(events[0]?.metadata).toEqual({ accessLevel: "member", file: "left" });
  });

  it("answers false and records nothing when there is no such document", async () => {
    const { service, calls, events } = fakes(null);
    await expect(service.remove(ADMIN, DOC)).resolves.toBe(false);
    expect(calls).toEqual([`find ${DOC}`]);
    expect(events).toEqual([]);
  });

  it("answers false and records nothing when another Admin deleted it a moment before", async () => {
    const { service, calls, events } = fakes(uploaded, { goneBeforeDelete: true });
    await expect(service.remove(ADMIN, DOC)).resolves.toBe(false);
    expect(calls.some((call) => call.startsWith("remove object"))).toBe(false);
    expect(events).toEqual([]);
  });
});
