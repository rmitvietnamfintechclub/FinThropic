// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withErrorHandler, type Handler } from "@/server/middlewares/withErrorHandler";
import * as admin from "./adminHandlers";
import { mockIndexing, resetMockAdmin } from "./adminStore";
import { CONSENT_COOKIE, SESSION_COOKIE, setCookie } from "./session";

const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  NODE_ENV: "development",
  SUPABASE_SECRET_KEY: "test-secret",
  MOCK_AUTH_ACCOUNTS: JSON.stringify([
    { email: "member@example.com", password: "member-test-pass", role: "member" },
    { email: "boss@example.com", password: "admin-test-pass", role: "admin" },
  ]),
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

const pair = (value: string) => value.split(";")[0];
const cookie = (email: string) =>
  `${pair(setCookie(SESSION_COOKIE, email))}; ${pair(setCookie(CONSENT_COOKIE, [email]))}`;

async function call(handler: Handler, path: string, who?: string, body?: object, method = "GET") {
  return withErrorHandler(handler)(
    new Request(`http://localhost${path}`, {
      method: body ? "POST" : method,
      headers: { cookie: who ? cookie(`${who}@example.com`) : "" },
      body: body && JSON.stringify(body),
    }),
  );
}
const asAdmin = async (handler: Handler, path: string, body?: object, method?: string) =>
  call(handler, path, "boss", body, method);

beforeEach(() => {
  mockIndexing.perFileMs = 0;
  resetMockAdmin();
});

describe("mock admin permissions", () => {
  const handlers = Object.entries(admin);

  it.each(handlers)("%s refuses guests (401) and members (403)", async (_name, handler) => {
    expect((await call(handler, "/api/x", undefined, {})).status).toBe(401);
    expect((await call(handler, "/api/x", "member", {})).status).toBe(403);
  });
});

describe("flow: upload a batch, watch it, retry the failed file", () => {
  it("goes from uploading to ready or failed, then ready after a retry", async () => {
    const created = await (
      await asAdmin(admin.mockCreateBatch, "/api/documents/batches", {
        accessLevel: "ebmb",
        academicYear: "2026",
        files: [
          { name: "good.pdf", size: 10 },
          { name: "broken.pdf", size: 10 },
        ],
      })
    ).json();
    const batch = `/api/documents/batches/${created.batchId}`;
    await asAdmin(admin.mockBatchUploaded, `${batch}/uploaded`, {});
    const statuses = async () =>
      (await (await asAdmin(admin.mockBatchStatus, batch)).json()).files.map(
        (file: { status: string }) => file.status,
      );
    expect(await statuses()).toEqual(["ready", "failed"]);

    const retry = `/api/documents/${created.files[1].documentId}/retry`;
    expect((await asAdmin(admin.mockRetryDocument, retry, {})).status).toBe(202);
    expect(await statuses()).toEqual(["ready", "ready"]);
  });

  it("flags a duplicate and refuses a file over 20 MB", async () => {
    const batch = (name: string, size: number) =>
      asAdmin(admin.mockCreateBatch, "/api/documents/batches", {
        accessLevel: "member",
        academicYear: "2026",
        files: [{ name, size }],
      });
    const twice = await (await batch("Sample Club Charter.docx", 240_000)).json();
    expect(twice.files[0]).toMatchObject({ documentId: null });
    expect((await batch("large.pdf", 25 * 1024 * 1024)).status).toBe(400);
  });
});

describe("flow: create and deactivate an account", () => {
  it("creates once, deactivates, and records both", async () => {
    const input = { name: "New Person", email: "new.person@example.com", role: "member" };
    const created = await asAdmin(admin.mockCreateUser, "/api/users", input);
    expect(created.status).toBe(201);
    expect((await asAdmin(admin.mockCreateUser, "/api/users", input)).status).toBe(409);

    const { id } = await created.json();
    const changed = await asAdmin(admin.mockUpdateUser, `/api/users/${id}`, {
      status: "deactivated",
    });
    await expect(changed.json()).resolves.toMatchObject({ status: "deactivated" });
    const log = await (await asAdmin(admin.mockListAudit, "/api/audit")).json();
    expect(log.items.slice(0, 2).map((event: { action: string }) => event.action)).toEqual([
      "deactivate",
      "create account",
    ]);
  });

  it("never lets an Admin deactivate their own account", async () => {
    const list = await (await asAdmin(admin.mockListUsers, "/api/users?search=boss@")).json();
    const own = `/api/users/${list.items[0].id}`;
    expect((await asAdmin(admin.mockUpdateUser, own, { status: "deactivated" })).status).toBe(409);
  });
});

describe("roster preview and save", () => {
  it("counts new, existing and invalid rows, and creates only the new ones", async () => {
    const csv =
      "name,email,role\nA Person,a@example.com,member\nB,member@example.com,member\nC,nope,member\n";
    const preview = await (
      await asAdmin(admin.mockRosterPreview, "/api/users/import/preview", { csv })
    ).json();
    expect(preview.rows.map((row: { state: string }) => row.state)).toEqual([
      "new",
      "existing",
      "invalid",
    ]);
    const saved = await (await asAdmin(admin.mockRosterSave, "/api/users/import", { csv })).json();
    expect(saved).toMatchObject({ created: 1, existing: 1 });
    expect(saved.invalid).toHaveLength(1);
  });
});

describe("duplicates are matched by name and size (#130)", () => {
  it("accepts a new version with the same name and another size", async () => {
    const send = async (size: number) =>
      (
        await (
          await asAdmin(admin.mockCreateBatch, "/api/documents/batches", {
            accessLevel: "member",
            academicYear: "2027",
            files: [{ name: "Sample Club Charter.docx", size }],
          })
        ).json()
      ).files[0];
    expect((await send(250_000)).documentId).not.toBeNull();
    // The very same file again is flagged.
    expect((await send(250_000)).documentId).toBeNull();
  });
});
