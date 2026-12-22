import { beforeEach, describe, expect, it, vi } from "vitest";
import { CALLERS, type Caller, callAs, expectedFor, type Route } from "./permissions";

// Permission matrix (docs/PERMISSIONS.md) through real route files and their real wrappers. Only
// the doors behind the wrappers are faked: auth (by the harness) and the controller each route
// calls, which records the call so a refused request can be shown to have done nothing.
const calls = vi.hoisted(() => ({ made: [] as string[] }));

vi.mock("@/server/modules/auth", async () => (await import("./permissions")).fakeAuthModule);
vi.mock("@/server/mock/config", () => ({
  mockEnabled: () => false,
  mockChatEnabled: () => false,
}));

const record = (name: string) => async () => {
  calls.made.push(name);
  return Response.json({ ok: true });
};

vi.mock("@/server/modules/audit", () => ({ auditController: { list: record("audit.list") } }));
vi.mock("@/server/modules/accounts", () => ({
  usersController: { create: record("users.create") },
  rosterController: { preview: record("roster.preview"), save: record("roster.save") },
  userListController: { list: record("users.list") },
  consentController: { accept: record("consent.accept") },
  ownAccountController: { read: record("account.read"), rename: record("account.rename") },
}));
vi.mock("@/server/modules/chat", () => ({
  CHAT_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  conversationController: { rate: record("ratings.rate") },
}));
vi.mock("@/server/modules/documents", () => ({
  uploadController: { createBatch: record("documents.createBatch") },
  documentListController: { list: record("documents.list") },
}));

const audit = await import("@/app/api/audit/route");
const users = await import("@/app/api/users/route");
const roster = await import("@/app/api/users/import/route");
const rosterPreview = await import("@/app/api/users/import/preview/route");
const documents = await import("@/app/api/documents/route");
const batches = await import("@/app/api/documents/batches/route");
const consent = await import("@/app/api/consent/route");
const account = await import("@/app/api/account/route");
const ratings = await import("@/app/api/ratings/route");

const SIGNED_IN: Caller[] = ["member", "ebmb", "admin"];

interface Case {
  name: string;
  route: Route;
  url: string;
  method: string;
  body?: unknown;
  allowed: Caller[];
}

const cases: Case[] = [
  {
    name: "GET /api/audit",
    route: audit.GET,
    url: "/api/audit",
    method: "GET",
    allowed: ["admin"],
  },
  {
    name: "GET /api/users",
    route: users.GET,
    url: "/api/users",
    method: "GET",
    allowed: ["admin"],
  },
  {
    name: "POST /api/users",
    route: users.POST,
    url: "/api/users",
    method: "POST",
    body: { name: "A", email: "s1234567@rmit.edu.vn", role: "member", semester: "2026C" },
    allowed: ["admin"],
  },
  {
    name: "POST /api/users/import/preview",
    route: rosterPreview.POST,
    url: "/api/users/import/preview",
    method: "POST",
    body: { csv: "name,email,role,semester" },
    allowed: ["admin"],
  },
  {
    name: "POST /api/users/import",
    route: roster.POST,
    url: "/api/users/import",
    method: "POST",
    body: { csv: "name,email,role,semester" },
    allowed: ["admin"],
  },
  {
    name: "GET /api/documents",
    route: documents.GET,
    url: "/api/documents",
    method: "GET",
    allowed: ["admin"],
  },
  {
    name: "POST /api/documents/batches",
    route: batches.POST,
    url: "/api/documents/batches",
    method: "POST",
    body: { files: [] },
    allowed: ["admin"],
  },
  {
    name: "POST /api/consent",
    route: consent.POST,
    url: "/api/consent",
    method: "POST",
    body: {},
    allowed: SIGNED_IN,
  },
  {
    name: "POST /api/ratings",
    route: ratings.POST,
    url: "/api/ratings",
    method: "POST",
    body: { requestId: "req-1", rating: "up" },
    allowed: SIGNED_IN,
  },
  {
    name: "GET /api/account",
    route: account.GET,
    url: "/api/account",
    method: "GET",
    allowed: SIGNED_IN,
  },
  {
    name: "PATCH /api/account",
    route: account.PATCH,
    url: "/api/account",
    method: "PATCH",
    body: { name: "New Name" },
    allowed: SIGNED_IN,
  },
];

beforeEach(() => {
  calls.made = [];
});

describe.each(cases)("$name", ({ route, url, method, body, allowed }) => {
  it.each(CALLERS)("as %s", async (caller) => {
    const response = await callAs(caller, route, { url: `http://localhost${url}`, method, body });
    const want = expectedFor(caller, allowed);
    if (want.status === "allowed") {
      expect(response.status).toBe(200);
      expect(calls.made).toHaveLength(1);
      return;
    }
    expect(response.status).toBe(want.status);
    await expect(response.json()).resolves.toMatchObject({ error: want.error });
    expect(calls.made).toEqual([]);
  });
});
