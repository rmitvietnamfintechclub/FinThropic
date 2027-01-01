import { beforeEach, describe, expect, it, vi } from "vitest";
import { CALLERS, type Caller, callAs, expectedFor, type Route } from "./permissions";

// Permission matrix (docs/PERMISSIONS.md) through real route files and their real wrappers. Only
// the doors behind the wrappers are faked: auth (by the harness) and the controller each route
// calls, which records the call so a refused request can be shown to have done nothing.
const calls = vi.hoisted(() => ({ made: [] as string[] }));

const record = vi.hoisted(() => (name: string) => async () => {
  calls.made.push(name);
  return Response.json({ ok: true });
});
// High enough that five callers never meet a limit.
const limit = vi.hoisted(() => ({ limit: 1000, windowSeconds: 60 }));

vi.mock("@/server/modules/auth", async () => ({
  ...(await import("./permissions")).fakeAuthModule,
  authController: { signIn: record("auth.signIn"), signOut: record("auth.signOut") },
  passwordController: {
    forgotPassword: record("auth.forgotPassword"),
    setPassword: record("auth.setPassword"),
  },
  ownPasswordController: { change: record("auth.changeOwnPassword") },
  CHANGE_PASSWORD_LIMIT: limit,
  SIGN_IN_LIMITS: { perIpAndEmail: limit, perIp: limit },
  FORGOT_PASSWORD_LIMITS: { perIpAndEmail: limit, perIp: limit },
  SET_PASSWORD_LIMITS: { perIp: limit },
}));
vi.mock("@/server/mock/config", () => ({
  mockEnabled: () => false,
  mockChatEnabled: () => false,
}));

vi.mock("@/server/modules/health", () => ({ healthController: record("health") }));
vi.mock("@/server/modules/audit", () => ({ auditController: { list: record("audit.list") } }));
vi.mock("@/server/modules/accounts", () => ({
  usersController: {
    create: record("users.create"),
    update: record("users.update"),
    resendInvitation: record("users.resendInvitation"),
  },
  rosterController: { preview: record("roster.preview"), save: record("roster.save") },
  userListController: { list: record("users.list") },
  consentController: { accept: record("consent.accept") },
  ownAccountController: {
    read: record("account.read"),
    rename: record("account.rename"),
    saveAvatar: record("account.saveAvatar"),
    removeAvatar: record("account.removeAvatar"),
    showAvatar: record("account.showAvatar"),
  },
}));
vi.mock("@/server/modules/chat", () => ({
  CHAT_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  chatController: record("chat.ask"),
  withChatApiEnabled: (handler: unknown) => handler,
  conversationController: {
    list: record("conversations.list"),
    open: record("conversations.open"),
    rename: record("conversations.rename"),
    remove: record("conversations.remove"),
    rate: record("ratings.rate"),
  },
}));
vi.mock("@/server/modules/documents", () => ({
  uploadController: { createBatch: record("documents.createBatch") },
  documentListController: { list: record("documents.list") },
  indexingController: {
    status: record("documents.batchStatus"),
    uploaded: record("documents.batchUploaded"),
    retry: record("documents.retry"),
  },
  documentLevelController: { update: record("documents.update") },
  documentRemovalController: { remove: record("documents.remove") },
  CITATION_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  citationController: record("citations.open"),
}));

vi.mock("@/server/modules/requests", () => ({
  REQUEST_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  requestController: {
    send: record("requests.send"),
    list: record("requests.list"),
    take: record("requests.take"),
    close: record("requests.close"),
  },
}));

// Every route file of the app. A new one is loaded here by itself, so it cannot be forgotten.
const routeFiles = import.meta.glob<Record<string, Route>>("../app/api/**/route.ts", {
  eager: true,
});
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** `POST /api/users/[id]` to its handler, for every method every route file exports. */
const routes = new Map(
  Object.entries(routeFiles).flatMap(([file, exported]) =>
    METHODS.filter((method) => method in exported).map((method): [string, Route] => [
      `${method} ${file.replace("../app", "").replace("/route.ts", "")}`,
      exported[method],
    ]),
  ),
);

const SIGNED_IN: Caller[] = ["member", "ebmb", "admin"];

const ADMIN: Caller[] = ["admin"];
const ANYONE = CALLERS;
/** Only the local mock answers so far: 404 for everybody in production (ADR 0020). */
const NOT_BUILT = "not built";

interface Rule {
  who: readonly Caller[] | typeof NOT_BUILT;
  body?: unknown;
  /** Also refused with 403 consent_required until the privacy notice is accepted. */
  needsConsent?: true;
}

const roster = { csv: "name,email,role,semester" };

// docs/PERMISSIONS.md and docs/ENDPOINTS.md, one line per route and method.
const rules: Record<string, Rule> = {
  "POST /api/auth/sign-in": { who: ANYONE, body: { email: "a@rmit.edu.vn", password: "p" } },
  "POST /api/auth/sign-out": { who: ANYONE },
  "POST /api/auth/forgot-password": { who: ANYONE, body: { email: "a@rmit.edu.vn" } },
  "POST /api/auth/set-password": { who: ANYONE, body: {} },
  "GET /api/health": { who: ANYONE },

  "POST /api/consent": { who: SIGNED_IN, body: {} },
  "GET /api/account": { who: SIGNED_IN },
  "PATCH /api/account": { who: SIGNED_IN, body: { name: "New Name" } },
  "POST /api/account/password": { who: SIGNED_IN, body: {} },
  "POST /api/account/avatar": { who: SIGNED_IN, body: {} },
  "DELETE /api/account/avatar": { who: SIGNED_IN },
  "GET /api/account/avatar/[id]": { who: SIGNED_IN },

  "POST /api/chat": { who: SIGNED_IN, body: { question: "Q" }, needsConsent: true },
  "GET /api/citations/[id]": { who: SIGNED_IN, needsConsent: true },
  "POST /api/ratings": { who: SIGNED_IN, body: { rating: "up" }, needsConsent: true },
  "GET /api/conversations": { who: SIGNED_IN },
  "GET /api/conversations/[id]": { who: SIGNED_IN },
  "PATCH /api/conversations/[id]": { who: SIGNED_IN, body: { title: "T" } },
  "DELETE /api/conversations/[id]": { who: SIGNED_IN },

  "GET /api/audit": { who: ADMIN },
  "GET /api/users": { who: ADMIN },
  "POST /api/users": { who: ADMIN, body: {} },
  "PATCH /api/users/[id]": { who: ADMIN, body: { status: "deactivated" } },
  "POST /api/users/[id]/invitation": { who: ADMIN },
  "POST /api/users/import/preview": { who: ADMIN, body: roster },
  "POST /api/users/import": { who: ADMIN, body: roster },

  "GET /api/documents": { who: ADMIN },
  "DELETE /api/documents/[id]": { who: ADMIN },
  "PATCH /api/documents/[id]": { who: ADMIN, body: { accessLevel: "ebmb" } },
  "POST /api/documents/[id]/retry": { who: ADMIN },
  "POST /api/documents/batches": { who: ADMIN, body: { files: [] } },
  "GET /api/documents/batches/[id]": { who: ADMIN },
  "POST /api/documents/batches/[id]/uploaded": { who: ADMIN },

  "POST /api/requests": { who: SIGNED_IN, body: { requestId: "r" }, needsConsent: true },
  "GET /api/requests": { who: SIGNED_IN },
  "POST /api/requests/[id]/take": { who: ADMIN },
  "POST /api/requests/[id]/close": { who: ADMIN, body: { outcome: "rejected", reason: "R" } },

  "GET /api/mock/reset": { who: NOT_BUILT },
};

/** The route called as `caller`, with a real id where the path has one. */
function call(name: string, caller: Caller, consentAt?: null) {
  const [method, path] = name.split(" ");
  const url = `http://localhost${path.replace("[id]", "11111111-1111-4111-8111-111111111111")}`;
  return callAs(caller, routes.get(name)!, { url, method, body: rules[name].body, consentAt });
}

beforeEach(() => {
  calls.made = [];
});

it("has a rule for every route and method, and no rule without a route", () => {
  expect(Object.keys(rules).sort()).toEqual([...routes.keys()].sort());
});

describe.each(Object.entries(rules))("%s", (name, { who }) => {
  it.each(CALLERS)("as %s", async (caller) => {
    const response = await call(name, caller);
    if (who === NOT_BUILT) {
      expect(response.status).toBe(404);
      expect(calls.made).toEqual([]);
      return;
    }
    const want = expectedFor(caller, who);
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

it.each(Object.keys(rules).filter((name) => rules[name].needsConsent))(
  "%s refuses a member who has not accepted the privacy notice",
  async (name) => {
    const response = await call(name, "member", null);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: "consent_required" });
    expect(calls.made).toEqual([]);
  },
);
