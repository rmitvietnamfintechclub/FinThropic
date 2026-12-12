import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { AuditQueryDto } from "@/contracts/audit.dto";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { REMOVED_ACCOUNT } from "../dtos/audit.dto";
import type { AuditLogReader, StoredAuditEvent } from "../interfaces/audit.interface";
import { createAuditController } from "./audit.controller";

const context: AuthedContext = {
  requestId: "req-1",
  session: { userId: "admin-1", role: "admin", accessToken: "tok" },
};

const stored = (change: Partial<StoredAuditEvent> = {}): StoredAuditEvent => ({
  id: "6f1c1a0e-0000-4000-8000-000000000001",
  actor: "admin-1",
  actorName: "Sample Admin",
  actorRole: "admin",
  action: "document.delete",
  target: "Sample Club Handbook.pdf",
  targetEmail: null,
  metadata: {},
  time: "2026-12-08 03:04:05.123456+00",
  ...change,
});

// A reader that remembers the query and answers one page with the given events.
function fakeReader(events: StoredAuditEvent[]) {
  const queries: AuditQueryDto[] = [];
  const reader: AuditLogReader = {
    list: async (query) => {
      queries.push(query);
      return { events, page: query.page, pageSize: query.pageSize, total: events.length };
    },
  };
  return { reader, queries };
}

async function list(events: StoredAuditEvent[], path = "/api/audit") {
  const { reader, queries } = fakeReader(events);
  const response = await createAuditController(reader).list(
    new Request(`http://localhost${path}`),
    context,
  );
  return { response, body: await response.json(), queries };
}

describe("audit controller: the filter", () => {
  it("reads the filter from the query string, with the contract's defaults", async () => {
    const { queries } = await list([], "/api/audit?actor=An&role=system&from=2026-12-01&page=2");
    expect(queries).toEqual([
      {
        actor: "An",
        action: "",
        role: "system",
        from: "2026-12-01",
        page: 2,
        pageSize: 20,
      },
    ]);
  });

  it.each([
    ["a page of 0", "?page=0"],
    ["a page size over 100", "?pageSize=101"],
    ["a date that is not YYYY-MM-DD", "?from=08/12/2026"],
    ["an unknown role", "?role=owner"],
  ])("refuses %s, which the error handler turns into 400", async (_what, search) => {
    await expect(list([], `/api/audit${search}`)).rejects.toBeInstanceOf(ZodError);
  });
});

describe("audit controller: the page", () => {
  it("answers 200 with a page in the contract's shape, not cached", async () => {
    const { response, body } = await list([stored()]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({
      items: [
        {
          id: "6f1c1a0e-0000-4000-8000-000000000001",
          actor: "Sample Admin",
          actorRole: "admin",
          action: "delete document",
          target: "Sample Club Handbook.pdf",
          time: "2026-12-08T03:04:05.123Z",
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
  });

  it("sends the action name the screen knows for every stored key", async () => {
    const keys = [
      ["document.upload", "upload"],
      ["document.reclassify", "level change"],
      ["account.change_role", "role change"],
      ["account.deactivate", "deactivate"],
      ["account.reactivate", "reactivated"],
    ];
    const { body } = await list(keys.map(([action]) => stored({ action })));
    expect(body.items.map((item: { action: string }) => item.action)).toEqual(
      keys.map(([, name]) => name),
    );
  });

  it("marks an event with no actor as the system's", async () => {
    const { body } = await list([stored({ actor: null, actorName: null, actorRole: null })]);
    expect(body.items[0]).toMatchObject({ actor: null, actorRole: null });
  });

  it("never shows an actor whose profile is gone as the system, and leaves the role out", async () => {
    const { body } = await list([stored({ actorName: null, actorRole: null })]);
    expect(body.items[0].actor).toBe(REMOVED_ACCOUNT);
    expect(body.items[0]).not.toHaveProperty("actorRole");
  });

  it("shows an account event's target as the account's email, never its user id", async () => {
    const { body } = await list([
      stored({ action: "account.create", target: "u2", targetEmail: "s3999001@rmit.edu.vn" }),
      stored({ action: "account.deactivate", target: "u3", targetEmail: null }),
    ]);
    expect(body.items[0].target).toBe("s3999001@rmit.edu.vn");
    // The account is gone, so its id is all the log has left.
    expect(body.items[1].target).toBe("u3");
  });

  it("lists every file of a batch upload, with the summary as the target", async () => {
    const files = ["a.pdf", "b.docx", "c.xlsx"];
    const { body } = await list([
      stored({ action: "document.upload", target: "3 files", metadata: { files } }),
      stored({ action: "document.upload", target: "one.pdf", metadata: { files: ["one.pdf"] } }),
    ]);
    expect(body.items[0]).toMatchObject({ target: "3 files", targets: files });
    expect(body.items[1]).not.toHaveProperty("targets");
  });

  it("sends no metadata and no user id", async () => {
    const { body } = await list([
      stored({
        action: "account.create",
        target: "u2",
        targetEmail: "s1@rmit.edu.vn",
        metadata: { role: "member" },
      }),
    ]);
    expect(body.items[0]).not.toHaveProperty("metadata");
    expect(JSON.stringify(body)).not.toContain("admin-1");
  });

  it("shows an action it does not know by its key", async () => {
    const { body } = await list([stored({ action: "document.rename" })]);
    expect(body.items[0].action).toBe("document.rename");
  });

  it("answers 500 and logs the field, never the value, when a stored event breaks the contract", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { reader } = fakeReader([
      stored({ actorRole: "owner" as StoredAuditEvent["actorRole"] }),
    ]);
    // The route's outer wrapper; withAuth and withRole are left out, as the session is given.
    const route = withErrorHandler((request, { requestId }) =>
      createAuditController(reader).list(request, { ...context, requestId }),
    );
    const response = await route(new Request("http://localhost/api/audit"));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: "internal_error" });
    const line = JSON.stringify(logged.mock.calls);
    expect(line).toContain("audit event breaks the contract at: actorRole");
    expect(line).not.toContain("owner");
    expect(line).not.toContain("Sample Admin");
    logged.mockRestore();
  });
});
